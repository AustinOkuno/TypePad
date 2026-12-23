import { invoke } from '@tauri-apps/api/core';
import type { Backend, Entry, NoteVersion, SearchHit, SyncInfo, SyncResult } from './types';
import { TauriDictation } from '../dictation/tauri';

/** Thin wrappers over the Rust commands in src-tauri/src/notes.rs. */
export class TauriBackend implements Backend {
  readonly kind = 'tauri' as const;
  readonly dictation = new TauriDictation();
  notesDir() {
    return invoke<string>('notes_dir');
  }
  notesDirExists() {
    return invoke<boolean>('notes_dir_exists');
  }
  createNotesDir() {
    return invoke<void>('create_notes_dir');
  }
  listTree() {
    return invoke<Entry[]>('list_tree');
  }
  readNote(path: string) {
    return invoke<string>('read_note', { path });
  }
  writeNote(path: string, content: string) {
    return invoke<void>('write_note', { path, content });
  }
  readImage(path: string) {
    return invoke<string>('read_image', { path });
  }
  writeImage(path: string, data: string) {
    return invoke<void>('write_image', { path, data });
  }
  clipboardPictures() {
    return invoke<string[]>('clipboard_pictures');
  }
  createFolder(path: string) {
    return invoke<void>('create_folder', { path });
  }
  rename(from: string, to: string) {
    return invoke<void>('rename_entry', { from, to });
  }
  trash(path: string) {
    return invoke<string>('trash_entry', { path });
  }
  search(query: string) {
    return invoke<SearchHit[]>('search_notes', { query });
  }
  previews(paths: string[]) {
    return invoke<Record<string, string>>('note_previews', { paths });
  }
  loadSettings() {
    return invoke<Record<string, unknown>>('load_settings');
  }
  saveSettings(settings: Record<string, unknown>) {
    return invoke<void>('save_settings', { settings });
  }
  print() {
    return invoke<void>('print_page');
  }
  syncInfo() {
    return invoke<SyncInfo>('sync_info');
  }
  syncSetup(remote: string) {
    return invoke<SyncInfo>('sync_setup', { remote });
  }
  syncNow() {
    return invoke<SyncResult>('sync_now');
  }
  noteHistory(path: string) {
    return invoke<NoteVersion[]>('note_history', { path });
  }
  noteVersion(version: NoteVersion) {
    return invoke<string>('note_version', { id: version.id, path: version.path });
  }
}
