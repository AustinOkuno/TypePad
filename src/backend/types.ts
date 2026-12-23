import type { DictationApi } from '../dictation/api';

/** A file or folder inside the notes folder. Paths are relative, `/`-separated. */
export interface Entry {
  name: string;
  path: string;
  isDir: boolean;
  modified: number; // unix ms
  children?: Entry[];
}

export interface NoteVersion {
  /** Git commit id (or a mock id in the browser build). */
  id: string;
  /** Unix ms. */
  time: number;
  /** Commit message, e.g. "TypePad sync from laptop". */
  label: string;
  /** The note's path in that version (it may have been renamed since). */
  path: string;
}

export interface SearchHit {
  path: string;
  line: number;
  snippet: string;
}

/** What the notes folder's git sync looks like right now. */
export interface SyncInfo {
  gitInstalled: boolean;
  /** The notes folder is a git repo (sync is set up). */
  repo: boolean;
  /** `origin` URL; empty = local history only. */
  remote: string;
  branch: string;
}

export interface SyncResult {
  committed: boolean;
  /** Notes changed on disk by the other device. */
  changed: string[];
  /** Conflict copies created ("Name (conflict <date>).md"): both versions kept. */
  conflicts: string[];
  pushed: boolean;
}

/**
 * Everything the UI needs from the outside world. The Tauri implementation
 * talks to Rust; the memory implementation lets the UI run in a plain browser
 * (dev server, Playwright e2e tests, screenshots).
 */
export interface Backend {
  readonly kind: 'tauri' | 'memory';
  notesDir(): Promise<string>;
  /** False when the notes folder was moved, renamed or deleted outside TypePad. */
  notesDirExists(): Promise<boolean>;
  /** Create the notes folder (first run, or the user chose a new empty one). */
  createNotesDir(): Promise<void>;
  listTree(): Promise<Entry[]>;
  readNote(path: string): Promise<string>;
  writeNote(path: string, content: string): Promise<void>;
  /** A picture in the notes folder, as a `data:` URL. */
  readImage(path: string): Promise<string>;
  /** Save a new picture (base64). Never overwrites one. */
  writeImage(path: string, data: string): Promise<void>;
  /** Pictures on the system clipboard that the paste event didn't include, as `data:` URLs. */
  clipboardPictures(): Promise<string[]>;
  createFolder(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** Moves to `.trash/` inside the notes folder and returns where it went. Nothing is deleted for good. */
  trash(path: string): Promise<string>;
  search(query: string): Promise<SearchHit[]>;
  /** The first few hundred characters of each note, for the file tiles. */
  previews(paths: string[]): Promise<Record<string, string>>;
  loadSettings(): Promise<Record<string, unknown>>;
  saveSettings(settings: Record<string, unknown>): Promise<void>;
  /** Open the print dialog for the current page (Save as PDF lives there). */
  print(): Promise<void>;
  syncInfo(): Promise<SyncInfo>;
  /** Make the notes folder a git repo pointing at `remote` (empty = local history only). */
  syncSetup(remote: string): Promise<SyncInfo>;
  /** Commit, pull --rebase, push. Never loses text: conflicts keep both versions. */
  syncNow(): Promise<SyncResult>;
  /** Earlier versions of a note, newest first (from sync's git history). */
  noteHistory(path: string): Promise<NoteVersion[]>;
  /** The note's text as it was in `version`. */
  noteVersion(version: NoteVersion): Promise<string>;
  /** Offline speech-to-text. */
  readonly dictation: DictationApi;
}
