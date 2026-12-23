//! Pictures on the system clipboard, for the Linux app only. WebKitGTK gives
//! the page's paste event no image data at all (a screenshot arrives as an
//! empty paste), so the UI asks here instead. WebView2 on Windows passes
//! pictures to the page itself.

#[cfg(target_os = "linux")]
pub use linux::pictures;

/// `data:` URLs of the pictures on the clipboard; empty if there are none.
#[cfg(not(target_os = "linux"))]
pub fn pictures(_app: &tauri::AppHandle) -> Result<Vec<String>, String> {
    Ok(Vec::new())
}

#[cfg(target_os = "linux")]
mod linux {
    use crate::notes::{data_url, image_mime};
    use gtk::{gdk, glib};
    use std::path::PathBuf;
    use std::sync::mpsc::{channel, Sender};
    use std::time::Duration;

    enum Found {
        Files(Vec<PathBuf>),
        Bytes(&'static str, Vec<u8>),
        Nothing,
    }

    /// Kept byte for byte. Anything else GTK can decode is converted to PNG.
    const AS_IS: [&str; 4] = ["image/png", "image/jpeg", "image/webp", "image/gif"];

    /// `data:` URLs of the pictures on the clipboard; empty if there are none.
    /// Call from a worker thread: GTK answers on the main one.
    pub fn pictures(app: &tauri::AppHandle) -> Result<Vec<String>, String> {
        let (tx, rx) = channel();
        app.run_on_main_thread(move || request(tx))
            .map_err(|e| e.to_string())?;
        let found = rx
            .recv_timeout(Duration::from_secs(10))
            .map_err(|_| "the clipboard didn't answer".to_string())?;
        match found {
            Found::Bytes(mime, bytes) => Ok(vec![data_url(mime, &bytes)]),
            Found::Files(paths) => paths
                .iter()
                .filter_map(|p| Some((p, image_mime(p)?)))
                .map(|(p, mime)| {
                    let bytes = std::fs::read(p).map_err(|e| e.to_string())?;
                    Ok(data_url(mime, &bytes))
                })
                .collect(),
            Found::Nothing => Ok(Vec::new()),
        }
    }

    /// Callbacks, not `wait_for_*`: those spin a nested main loop.
    fn request(tx: Sender<Found>) {
        let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
        clipboard.request_uris(move |clipboard, uris| {
            let files = picture_files(uris.iter().map(|u| u.as_str()));
            if !files.is_empty() {
                let _ = tx.send(Found::Files(files));
                return;
            }
            clipboard.request_contents(&gdk::Atom::intern("TARGETS"), move |clipboard, data| {
                let targets = data.targets().unwrap_or_default();
                let offered: Vec<String> = targets.iter().map(|t| t.name().to_string()).collect();
                if let Some(mime) = AS_IS.into_iter().find(|m| offered.iter().any(|o| o == m)) {
                    clipboard.request_contents(&gdk::Atom::intern(mime), move |_, data| {
                        let bytes = data.data();
                        let _ = tx.send(if bytes.is_empty() {
                            Found::Nothing
                        } else {
                            Found::Bytes(mime, bytes)
                        });
                    });
                } else if offered.iter().any(|o| o.starts_with("image/")) {
                    clipboard.request_image(move |_, image| {
                        let png = image.and_then(|i| i.save_to_bufferv("png", &[]).ok());
                        let _ = tx.send(match png {
                            Some(bytes) => Found::Bytes("image/png", bytes),
                            None => Found::Nothing,
                        });
                    });
                } else {
                    let _ = tx.send(Found::Nothing);
                }
            });
        });
    }

    /// Local picture files among the copied ones (Ctrl+C in the file manager).
    fn picture_files<'a>(uris: impl Iterator<Item = &'a str>) -> Vec<PathBuf> {
        uris.filter_map(|u| glib::filename_from_uri(u).ok())
            .map(|(path, _host)| path)
            .filter(|p| image_mime(p).is_some())
            .collect()
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn only_local_picture_files_count() {
            let uris = [
                "file:///home/a/My%20cat.PNG",
                "file:///home/a/notes.pdf",
                "https://example.com/a.png",
            ];
            assert_eq!(
                picture_files(uris.into_iter()),
                vec![PathBuf::from("/home/a/My cat.PNG")]
            );
        }
    }
}
