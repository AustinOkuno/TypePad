//! Downloading the whisper model on first use.

use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// English "base" model: a good balance of accuracy and speed on a laptop CPU.
pub const MODEL_FILE: &str = "ggml-base.en.bin";
pub const MODEL_URL: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin";
/// Shown to the user before downloading.
pub const MODEL_BYTES: u64 = 147_964_211;

/// whisper.cpp model files start with the magic 0x67676d6c, little-endian.
const MAGIC: [u8; 4] = [0x6c, 0x6d, 0x67, 0x67];

pub fn model_path(models_dir: &Path) -> PathBuf {
    models_dir.join(MODEL_FILE)
}

/// True when the file exists and looks like a whisper.cpp model.
pub fn is_valid_model(path: &Path) -> bool {
    let mut head = [0u8; 4];
    fs::File::open(path)
        .and_then(|mut f| f.read_exact(&mut head))
        .map(|_| head == MAGIC)
        .unwrap_or(false)
}

/// Download `url` to `dest` via a `.part` file, reporting `(done, total)`.
/// `total` is 0 when the server does not say. Cancelling leaves no file behind.
pub fn download(
    url: &str,
    dest: &Path,
    cancel: &AtomicBool,
    mut progress: impl FnMut(u64, u64),
) -> Result<(), String> {
    if let Some(dir) = dest.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Couldn't create {}: {e}", dir.display()))?;
    }
    let part = dest.with_extension("part");
    let result = fetch_to(url, &part, cancel, &mut progress);
    if let Err(e) = result {
        let _ = fs::remove_file(&part);
        return Err(e);
    }
    if !is_valid_model(&part) {
        let _ = fs::remove_file(&part);
        return Err("The downloaded file isn't a speech model. Try again later.".into());
    }
    fs::rename(&part, dest).map_err(|e| e.to_string())
}

fn fetch_to(
    url: &str,
    part: &Path,
    cancel: &AtomicBool,
    progress: &mut impl FnMut(u64, u64),
) -> Result<(), String> {
    let resp = ureq::get(url)
        .call()
        .map_err(|e| format!("Download failed: {e}. Are you online?"))?;
    let total = resp
        .headers()
        .get("content-length")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);
    let mut reader = resp.into_body().into_reader();
    let mut file = fs::File::create(part).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 256 * 1024];
    let mut done = 0u64;
    let mut last = Instant::now() - Duration::from_secs(1);
    progress(0, total);
    loop {
        if cancel.load(Ordering::SeqCst) {
            return Err("cancelled".into());
        }
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Download interrupted: {e}"))?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        done += n as u64;
        if last.elapsed() >= Duration::from_millis(100) {
            progress(done, total);
            last = Instant::now();
        }
    }
    file.sync_all().map_err(|e| e.to_string())?;
    if total > 0 && done != total {
        return Err("Download was incomplete. Try again.".into());
    }
    progress(done, total.max(done));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;

    /// Serve `body` once over plain HTTP and return the URL.
    fn serve(body: Vec<u8>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut line = String::new();
                while reader.read_line(&mut line).unwrap_or(0) > 2 {
                    line.clear();
                }
                let head = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = stream.write_all(head.as_bytes());
                let _ = stream.write_all(&body);
            }
        });
        format!("http://{addr}/model.bin")
    }

    fn fake_model(len: usize) -> Vec<u8> {
        let mut v = MAGIC.to_vec();
        v.resize(len, 7);
        v
    }

    #[test]
    fn downloads_and_reports_progress() {
        let dir = tempfile::tempdir().unwrap();
        let dest = model_path(&dir.path().join("models"));
        let url = serve(fake_model(600_000));
        let mut seen = Vec::new();
        download(&url, &dest, &AtomicBool::new(false), |d, t| {
            seen.push((d, t))
        })
        .unwrap();
        assert!(is_valid_model(&dest));
        assert_eq!(fs::metadata(&dest).unwrap().len(), 600_000);
        assert_eq!(seen.last(), Some(&(600_000, 600_000)));
        assert!(!dest.with_extension("part").exists());
    }

    #[test]
    fn rejects_files_that_are_not_models() {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join(MODEL_FILE);
        let url = serve(b"<html>not found</html>".to_vec());
        let err = download(&url, &dest, &AtomicBool::new(false), |_, _| {}).unwrap_err();
        assert!(err.contains("isn't a speech model"), "{err}");
        assert!(!dest.exists());
        assert!(!dest.with_extension("part").exists());
    }

    #[test]
    fn cancel_leaves_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join(MODEL_FILE);
        let url = serve(fake_model(100_000));
        let err = download(&url, &dest, &AtomicBool::new(true), |_, _| {}).unwrap_err();
        assert_eq!(err, "cancelled");
        assert!(!dest.exists());
        assert!(!dest.with_extension("part").exists());
    }

    #[test]
    fn offline_gives_a_friendly_error() {
        let dir = tempfile::tempdir().unwrap();
        // Port 9 on localhost: nothing listens there.
        let err = download(
            "http://127.0.0.1:9/x",
            &dir.path().join(MODEL_FILE),
            &AtomicBool::new(false),
            |_, _| {},
        )
        .unwrap_err();
        assert!(err.contains("Are you online?"), "{err}");
    }

    #[test]
    fn validates_magic() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("m.bin");
        assert!(!is_valid_model(&p));
        fs::write(&p, fake_model(10)).unwrap();
        assert!(is_valid_model(&p));
        fs::write(&p, b"nope").unwrap();
        assert!(!is_valid_model(&p));
    }
}
