mod dictation;
mod notes;
mod settings;

use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{Manager, State};

struct AppState {
    notes_root: Mutex<PathBuf>,
    settings_file: PathBuf,
    default_root: PathBuf,
}

impl AppState {
    fn root(&self) -> PathBuf {
        self.notes_root.lock().unwrap().clone()
    }
}

type Res<T> = Result<T, String>;

#[tauri::command]
fn notes_dir(s: State<AppState>) -> String {
    s.root().to_string_lossy().into_owned()
}

#[tauri::command]
fn list_tree(s: State<AppState>) -> Res<Vec<notes::Entry>> {
    notes::list_tree(&s.root())
}

#[tauri::command]
fn read_note(s: State<AppState>, path: String) -> Res<String> {
    notes::read_note(&s.root(), &path)
}

#[tauri::command]
fn write_note(s: State<AppState>, path: String, content: String) -> Res<()> {
    notes::write_note(&s.root(), &path, &content)
}

#[tauri::command]
fn create_folder(s: State<AppState>, path: String) -> Res<()> {
    notes::create_folder(&s.root(), &path)
}

#[tauri::command]
fn rename_entry(s: State<AppState>, from: String, to: String) -> Res<()> {
    notes::rename_entry(&s.root(), &from, &to)
}

#[tauri::command]
fn trash_entry(s: State<AppState>, path: String) -> Res<()> {
    notes::trash_entry(&s.root(), &path)
}

#[tauri::command]
fn search_notes(s: State<AppState>, query: String) -> Res<Vec<notes::SearchHit>> {
    notes::search(&s.root(), &query)
}

#[tauri::command]
fn load_settings(s: State<AppState>) -> Map<String, Value> {
    settings::load(&s.settings_file)
}

#[tauri::command]
fn save_settings(s: State<AppState>, settings: Map<String, Value>) -> Res<()> {
    settings::save(&s.settings_file, &settings)?;
    *s.notes_root.lock().unwrap() = notes_root_from(&settings, &s.default_root);
    Ok(())
}

fn notes_root_from(settings: &Map<String, Value>, default_root: &Path) -> PathBuf {
    settings
        .get("notesDir")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| default_root.to_path_buf())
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
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            notes_dir,
            list_tree,
            read_note,
            write_note,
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
            dictation::dictation_cancel
        ])
        .run(tauri::generate_context!())
        .expect("error while running TypePad");
}
