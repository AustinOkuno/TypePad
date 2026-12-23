mod clipboard;
mod dictation;
mod history;
mod notes;
mod settings;
mod sync;

use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{Manager, State};

struct AppState {
    notes_root: Mutex<PathBuf>,
    settings_file: PathBuf,
    default_root: PathBuf,
    /// Held by file writes and by sync while git rewrites files.
    fs_lock: Arc<Mutex<()>>,
    /// One sync at a time.
    sync_lock: Arc<Mutex<()>>,
}

impl AppState {
    fn root(&self) -> PathBuf {
        self.notes_root.lock().unwrap().clone()
    }
    /// The notes folder, for commands that write into it. Never recreates a
    /// missing folder: when Austin moves it in the file manager, a silently
    /// recreated empty folder looks exactly like every note was deleted.
    fn existing_root(&self) -> Res<PathBuf> {
        let root = self.root();
        if root.is_dir() {
            Ok(root)
        } else {
            Err(format!(
                "Your notes folder isn't at {} anymore. Choose where it is in Settings > Notes folder",
                root.display()
            ))
        }
    }
    fn fs(&self) -> std::sync::MutexGuard<'_, ()> {
        self.fs_lock.lock().unwrap_or_else(|e| e.into_inner())
    }
}

type Res<T> = Result<T, String>;

// File commands use `command(async)` so they run on a worker thread, not the
// UI thread: a save that waits for the sync's file lock (git rewriting the
// folder) must never freeze the window. Plain `fn` commands run on the main
// thread in Tauri v2.

#[tauri::command]
fn notes_dir(s: State<AppState>) -> String {
    s.root().to_string_lossy().into_owned()
}

#[tauri::command]
fn notes_dir_exists(s: State<AppState>) -> bool {
    s.root().is_dir()
}

/// Create the notes folder: first run, or "Start a new empty folder".
#[tauri::command]
fn create_notes_dir(s: State<AppState>) -> Res<()> {
    std::fs::create_dir_all(s.root()).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn list_tree(s: State<AppState>) -> Res<Vec<notes::Entry>> {
    let root = s.root();
    if !root.is_dir() {
        return Ok(Vec::new());
    }
    notes::list_tree(&root)
}

#[tauri::command(async)]
fn read_note(s: State<AppState>, path: String) -> Res<String> {
    notes::read_note(&s.root(), &path)
}

#[tauri::command(async)]
fn write_note(s: State<AppState>, path: String, content: String) -> Res<()> {
    let _g = s.fs();
    notes::write_note(&s.existing_root()?, &path, &content)
}

#[tauri::command(async)]
fn read_image(s: State<AppState>, path: String) -> Res<String> {
    notes::read_image(&s.root(), &path)
}

#[tauri::command(async)]
fn write_image(s: State<AppState>, path: String, data: String) -> Res<()> {
    let _g = s.fs();
    notes::write_image(&s.existing_root()?, &path, &data)
}

/// Pictures on the clipboard, where the webview hides them (Linux).
#[tauri::command(async)]
fn clipboard_pictures(app: tauri::AppHandle) -> Res<Vec<String>> {
    clipboard::pictures(&app)
}

#[tauri::command(async)]
fn create_folder(s: State<AppState>, path: String) -> Res<()> {
    let _g = s.fs();
    notes::create_folder(&s.existing_root()?, &path)
}

#[tauri::command(async)]
fn rename_entry(s: State<AppState>, from: String, to: String) -> Res<()> {
    let _g = s.fs();
    notes::rename_entry(&s.existing_root()?, &from, &to)
}

#[tauri::command(async)]
fn trash_entry(s: State<AppState>, path: String) -> Res<String> {
    let _g = s.fs();
    notes::trash_entry(&s.existing_root()?, &path)
}

#[tauri::command(async)]
fn search_notes(s: State<AppState>, query: String) -> Res<Vec<notes::SearchHit>> {
    notes::search(&s.root(), &query)
}

#[tauri::command(async)]
fn note_previews(
    s: State<AppState>,
    paths: Vec<String>,
) -> std::collections::HashMap<String, String> {
    notes::previews(&s.root(), &paths, 400)
}

#[tauri::command(async)]
fn load_settings(s: State<AppState>) -> Map<String, Value> {
    settings::load(&s.settings_file)
}

#[tauri::command(async)]
fn save_settings(s: State<AppState>, settings: Map<String, Value>) -> Res<()> {
    settings::save(&s.settings_file, &settings)?;
    *s.notes_root.lock().unwrap() = notes_root_from(&settings, &s.default_root);
    Ok(())
}

#[tauri::command]
async fn sync_info(s: State<'_, AppState>) -> Res<sync::SyncInfo> {
    let root = s.root();
    tauri::async_runtime::spawn_blocking(move || sync::info(&root))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn sync_setup(s: State<'_, AppState>, remote: String) -> Res<sync::SyncInfo> {
    let (root, busy) = (s.root(), s.sync_lock.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let _b = busy.lock().unwrap_or_else(|e| e.into_inner());
        sync::setup(&root, &remote)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn sync_now(s: State<'_, AppState>) -> Res<sync::SyncResult> {
    let (root, busy, fs_lock) = (s.root(), s.sync_lock.clone(), s.fs_lock.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let _b = busy.lock().unwrap_or_else(|e| e.into_inner());
        sync::sync(&root, &fs_lock)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn notes_root_from(settings: &Map<String, Value>, default_root: &Path) -> PathBuf {
    settings
        .get("notesDir")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| default_root.to_path_buf())
}

#[tauri::command]
async fn note_history(s: State<'_, AppState>, path: String) -> Res<Vec<history::Version>> {
    let root = s.root();
    tauri::async_runtime::spawn_blocking(move || history::history(&root, &path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn note_version(s: State<'_, AppState>, id: String, path: String) -> Res<String> {
    let root = s.root();
    tauri::async_runtime::spawn_blocking(move || history::version_text(&root, &id, &path))
        .await
        .map_err(|e| e.to_string())?
}

/// Opens the system print dialog (which also offers "Print to File" as PDF).
#[tauri::command]
fn print_page(window: tauri::WebviewWindow) -> Res<()> {
    window.print().map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(dictation::Dictation::default())
        .setup(|app| {
            let paths = app.path();
            let settings_file = paths.app_config_dir()?.join("settings.json");
            let default_root = paths
                .document_dir()
                .or_else(|_| paths.home_dir())?
                .join("TypePad");
            let initial = notes_root_from(&settings::load(&settings_file), &default_root);
            app.manage(AppState {
                notes_root: Mutex::new(initial),
                settings_file,
                default_root,
                fs_lock: Arc::default(),
                sync_lock: Arc::default(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            notes_dir,
            notes_dir_exists,
            create_notes_dir,
            list_tree,
            read_note,
            write_note,
            read_image,
            write_image,
            clipboard_pictures,
            create_folder,
            rename_entry,
            trash_entry,
            search_notes,
            load_settings,
            save_settings,
            dictation::dictation_status,
            dictation::dictation_download,
            dictation::dictation_cancel_download,
            dictation::dictation_start,
            dictation::dictation_stop,
            dictation::dictation_cancel,
            print_page,
            note_previews,
            note_history,
            note_version,
            sync_info,
            sync_setup,
            sync_now
        ])
        .run(tauri::generate_context!())
        .expect("error while running TypePad");
}
