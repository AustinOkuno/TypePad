//! Microphone capture with cpal, plus the pure sample conversions whisper needs
//! (mono, 16 kHz, f32).

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, SampleFormat, SizedSample};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

/// Whisper's expected input rate.
pub const WHISPER_RATE: u32 = 16_000;

/// A live recording. cpal streams are not `Send`, so the stream lives on its
/// own thread and this handle only holds the shared sample buffer.
pub struct Recording {
    samples: Arc<Mutex<Vec<f32>>>,
    rate: u32,
    channels: u16,
    stop: mpsc::Sender<()>,
    thread: Option<JoinHandle<()>>,
}

impl Recording {
    /// Open the default input device and start recording.
    /// Fails with a `no-mic:` error when there is no usable microphone.
    pub fn start() -> Result<Recording, String> {
        let (ready_tx, ready_rx) = mpsc::channel::<Result<(u32, u16), String>>();
        let (stop_tx, stop_rx) = mpsc::channel::<()>();
        let samples = Arc::new(Mutex::new(Vec::<f32>::new()));
        let buf = samples.clone();
        let thread = std::thread::Builder::new()
            .name("typepad-mic".into())
            .spawn(move || match open_stream(buf) {
                Ok((stream, rate, channels)) => {
                    let _ = ready_tx.send(Ok((rate, channels)));
                    // Block until told to stop (or the handle is dropped).
                    let _ = stop_rx.recv();
                    drop(stream);
                }
                Err(e) => {
                    let _ = ready_tx.send(Err(e));
                }
            })
            .map_err(|e| format!("no-mic: {e}"))?;
        match ready_rx.recv() {
            Ok(Ok((rate, channels))) => Ok(Recording {
                samples,
                rate,
                channels,
                stop: stop_tx,
                thread: Some(thread),
            }),
            Ok(Err(e)) => {
                let _ = thread.join();
                Err(e)
            }
            Err(_) => Err("no-mic: the microphone thread stopped unexpectedly".into()),
        }
    }

    /// Stop recording and return mono 16 kHz audio ready for whisper.
    pub fn finish(mut self) -> Vec<f32> {
        let _ = self.stop.send(());
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
        let raw = std::mem::take(&mut *self.samples.lock().unwrap());
        resample(&to_mono(&raw, self.channels), self.rate, WHISPER_RATE)
    }
}

impl Drop for Recording {
    fn drop(&mut self) {
        let _ = self.stop.send(());
    }
}

fn open_stream(buf: Arc<Mutex<Vec<f32>>>) -> Result<(cpal::Stream, u32, u16), String> {
    let host = cpal::default_host();
    let device = host
        .default_input_device()
        .ok_or("no-mic: no microphone found")?;
    let config = device
        .default_input_config()
        .map_err(|e| format!("no-mic: {e}"))?;
    let rate = config.sample_rate();
    let channels = config.channels();
    let format = config.sample_format();
    let config: cpal::StreamConfig = config.into();
    let stream = match format {
        SampleFormat::F32 => build::<f32>(&device, &config, buf),
        SampleFormat::I16 => build::<i16>(&device, &config, buf),
        SampleFormat::I32 => build::<i32>(&device, &config, buf),
        SampleFormat::U16 => build::<u16>(&device, &config, buf),
        SampleFormat::I8 => build::<i8>(&device, &config, buf),
        SampleFormat::U8 => build::<u8>(&device, &config, buf),
        other => Err(format!("no-mic: unsupported sample format {other}")),
    }?;
    stream.play().map_err(|e| format!("no-mic: {e}"))?;
    Ok((stream, rate, channels))
}

fn build<T>(
    device: &cpal::Device,
    config: &cpal::StreamConfig,
    buf: Arc<Mutex<Vec<f32>>>,
) -> Result<cpal::Stream, String>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    device
        .build_input_stream(
            *config,
            move |data: &[T], _: &cpal::InputCallbackInfo| {
                if let Ok(mut b) = buf.lock() {
                    b.extend(data.iter().map(|s| s.to_sample::<f32>()));
                }
            },
            |err| eprintln!("TypePad mic error: {err}"),
            None,
        )
        .map_err(|e| format!("no-mic: {e}"))
}

/// Average interleaved channels into one.
pub fn to_mono(samples: &[f32], channels: u16) -> Vec<f32> {
    let ch = channels.max(1) as usize;
    if ch == 1 {
        return samples.to_vec();
    }
    samples
        .chunks_exact(ch)
        .map(|frame| frame.iter().sum::<f32>() / ch as f32)
        .collect()
}

/// Linear-interpolation resampler. Good enough for speech going into whisper.
pub fn resample(samples: &[f32], from: u32, to: u32) -> Vec<f32> {
    if from == to || samples.is_empty() || from == 0 {
        return samples.to_vec();
    }
    let ratio = from as f64 / to as f64;
    let out_len = ((samples.len() as f64) / ratio).floor() as usize;
    (0..out_len)
        .map(|i| {
            let pos = i as f64 * ratio;
            let idx = pos.floor() as usize;
            let frac = (pos - idx as f64) as f32;
            let a = samples[idx];
            let b = *samples.get(idx + 1).unwrap_or(&a);
            a + (b - a) * frac
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mono_averages_frames() {
        assert_eq!(to_mono(&[1.0, 0.0, 0.5, 0.5], 2), vec![0.5, 0.5]);
        assert_eq!(to_mono(&[0.1, 0.2], 1), vec![0.1, 0.2]);
    }

    #[test]
    fn resample_changes_length_by_ratio() {
        let one_second_48k = vec![0.0f32; 48_000];
        assert_eq!(resample(&one_second_48k, 48_000, 16_000).len(), 16_000);
        let one_second_44k = vec![0.0f32; 44_100];
        let out = resample(&one_second_44k, 44_100, 16_000);
        assert!((out.len() as i64 - 16_000).abs() <= 1);
    }

    #[test]
    fn resample_interpolates() {
        let out = resample(&[0.0, 1.0, 2.0, 3.0], 2, 1);
        assert_eq!(out, vec![0.0, 2.0]);
        let up = resample(&[0.0, 1.0], 1, 2);
        assert_eq!(up, vec![0.0, 0.5, 1.0, 1.0]);
    }

    #[test]
    fn resample_same_rate_is_identity() {
        assert_eq!(resample(&[0.3, 0.4], 16_000, 16_000), vec![0.3, 0.4]);
    }
}
