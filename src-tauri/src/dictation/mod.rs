//! Offline dictation: record from the mic with cpal, transcribe locally with
//! whisper.cpp (via whisper-rs). The model is downloaded once into the app
//! data dir. Errors that the UI handles specially start with a code:
//! `no-model:`, `no-mic:`, `busy:`.

mod audio;
mod model;

use audio::{Recording, WHISPER_RATE};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

#[derive(Default)]
pub struct Dictation {
    recording: Mutex<Option<Recording>>,
    /// Loaded model, kept between dictations. Loading takes a second or two.
    ctx: Arc<Mutex<Option<Arc<WhisperContext>>>>,
    downloading: AtomicBool,
    cancel_download: AtomicBool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    supported: bool,
    model_ready: bool,
    model_name: &'static str,
    model_bytes: u64,
    recording: bool,
}

#[derive(Clone, Serialize)]
pub struct Progress {
    done: u64,
    total: u64,
}

type Res<T> = Result<T, String>;

fn models_dir(app: &AppHandle) -> Res<PathBuf> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("models"))
}

fn ready_model(app: &AppHandle) -> Res<Option<PathBuf>> {
    let path = model::model_path(&models_dir(app)?);
    Ok(model::is_valid_model(&path).then_some(path))
}

/// Load the model into the shared slot unless it's already there.
fn ensure_loaded(
    slot: &Mutex<Option<Arc<WhisperContext>>>,
    path: &std::path::Path,
) -> Res<Arc<WhisperContext>> {
    let mut guard = slot.lock().unwrap();
    if let Some(ctx) = guard.as_ref() {
        return Ok(ctx.clone());
    }
    let path = path.to_str().ok_or("Model path is not valid UTF-8")?;
    let ctx = WhisperContext::new_with_params(path, WhisperContextParameters::default())
        .map_err(|e| format!("no-model: the speech model couldn't be loaded ({e})"))?;
    let ctx = Arc::new(ctx);
    *guard = Some(ctx.clone());
    Ok(ctx)
}

#[tauri::command]
pub fn dictation_status(app: AppHandle, s: State<Dictation>) -> Res<Status> {
    Ok(Status {
        supported: true,
        model_ready: ready_model(&app)?.is_some(),
        model_name: model::MODEL_FILE,
        model_bytes: model::MODEL_BYTES,
        recording: s.recording.lock().unwrap().is_some(),
    })
}

#[tauri::command]
pub async fn dictation_download(app: AppHandle, on_progress: Channel<Progress>) -> Res<()> {
    let s = app.state::<Dictation>();
    if s.downloading.swap(true, Ordering::SeqCst) {
        return Err("busy: the model is already downloading".into());
    }
    s.cancel_download.store(false, Ordering::SeqCst);
    let dest = models_dir(&app).map(|d| model::model_path(&d));
    let app2 = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let s = app2.state::<Dictation>();
        model::download(
            model::MODEL_URL,
            &dest?,
            &s.cancel_download,
            |done, total| {
                let _ = on_progress.send(Progress { done, total });
            },
        )
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);
    s.downloading.store(false, Ordering::SeqCst);
    result
}

#[tauri::command]
pub fn dictation_cancel_download(s: State<Dictation>) {
    s.cancel_download.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub fn dictation_start(app: AppHandle, s: State<Dictation>) -> Res<()> {
    let mut rec = s.recording.lock().unwrap();
    if rec.is_some() {
        return Err("busy: already listening".into());
    }
    let path = ready_model(&app)?.ok_or("no-model: the speech model isn't downloaded yet")?;
    *rec = Some(Recording::start()?);
    // Warm the model up while the user talks so stopping feels quick.
    let slot = s.ctx.clone();
    std::thread::spawn(move || {
        let _ = ensure_loaded(&slot, &path);
    });
    Ok(())
}

/// Stop listening and return the transcribed text (possibly empty).
#[tauri::command]
pub async fn dictation_stop(app: AppHandle) -> Res<String> {
    let s = app.state::<Dictation>();
    let rec = s
        .recording
        .lock()
        .unwrap()
        .take()
        .ok_or("busy: not listening")?;
    let path = ready_model(&app)?.ok_or("no-model: the speech model is missing")?;
    let slot = s.ctx.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let audio = rec.finish();
        let ctx = ensure_loaded(&slot, &path)?;
        transcribe(&ctx, audio)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Throw away the current recording without transcribing.
#[tauri::command]
pub fn dictation_cancel(s: State<Dictation>) {
    s.recording.lock().unwrap().take();
}

fn transcribe(ctx: &WhisperContext, mut audio: Vec<f32>) -> Res<String> {
    // Under a third of a second is a stray key press, not speech.
    if audio.len() < WHISPER_RATE as usize / 3 {
        return Ok(String::new());
    }
    // whisper.cpp ignores clips shorter than a second; pad with silence.
    let min = WHISPER_RATE as usize + WHISPER_RATE as usize / 10;
    if audio.len() < min {
        audio.resize(min, 0.0);
    }
    let mut state = ctx.create_state().map_err(|e| e.to_string())?;
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    let threads = std::thread::available_parallelism()
        .map(|n| n.get().min(8))
        .unwrap_or(4);
    params.set_n_threads(threads as i32);
    params.set_language(Some("en"));
    params.set_no_context(true);
    params.set_suppress_blank(true);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_special(false);
    params.set_print_timestamps(false);
    state.full(params, &audio).map_err(|e| e.to_string())?;
    let raw: Vec<String> = state.as_iter().map(|seg| seg.to_string()).collect();
    Ok(clean_transcript(&raw.join(" ")))
}

/// Drop whisper's non-speech markers like `[BLANK_AUDIO]` or `(wind blowing)`
/// and tidy whitespace.
pub fn clean_transcript(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut depth = 0i32;
    for c in raw.chars() {
        match c {
            '[' | '(' => depth += 1,
            ']' | ')' if depth > 0 => depth -= 1,
            _ if depth == 0 => out.push(c),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Run with `TYPEPAD_WHISPER_MODEL=~/.local/share/<app>/models/ggml-base.en.bin
    /// cargo test -- --ignored` to check whisper.cpp end to end.
    #[test]
    #[ignore = "needs TYPEPAD_WHISPER_MODEL pointing at a downloaded model"]
    fn transcribes_with_a_real_model() {
        let path = PathBuf::from(std::env::var("TYPEPAD_WHISPER_MODEL").unwrap());
        let slot = Mutex::new(None);
        let ctx = ensure_loaded(&slot, &path).unwrap();
        let silence = vec![0.0f32; WHISPER_RATE as usize * 2];
        let text = transcribe(&ctx, silence).unwrap();
        assert!(text.len() < 40, "silence gave {text:?}");
        assert!(slot.lock().unwrap().is_some(), "model stays cached");
    }

    #[test]
    fn cleans_markers_and_spaces() {
        assert_eq!(
            clean_transcript(" Hello there.  How are you?"),
            "Hello there. How are you?"
        );
        assert_eq!(clean_transcript("[BLANK_AUDIO]"), "");
        assert_eq!(
            clean_transcript(" (wind blowing) It works. [Music]"),
            "It works."
        );
    }
}
