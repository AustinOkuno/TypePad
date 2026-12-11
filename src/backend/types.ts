import type { DictationApi } from '../dictation/api';

/** A file or folder inside the notes folder. Paths are relative, `/`-separated. */
export interface Entry {
  name: string;
  path: string;
  isDir: boolean;
  modified: number; // unix ms
  children?: Entry[];
}

export interface SearchHit {
  path: string;
  line: number;
  snippet: string;
}

/**
 * Everything the UI needs from the outside world. The Tauri implementation
 * talks to Rust; the memory implementation lets the UI run in a plain browser
 * (dev server, Playwright e2e tests, screenshots).
 */
export interface Backend {
  readonly kind: 'tauri' | 'memory';
  notesDir(): Promise<string>;
  listTree(): Promise<Entry[]>;
  readNote(path: string): Promise<string>;
  writeNote(path: string, content: string): Promise<void>;
  createFolder(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** Moves to `.trash/` inside the notes folder. Nothing is deleted for good. */
  trash(path: string): Promise<void>;
  search(query: string): Promise<SearchHit[]>;
  loadSettings(): Promise<Record<string, unknown>>;
  saveSettings(settings: Record<string, unknown>): Promise<void>;
  /** Offline speech-to-text. */
  readonly dictation: DictationApi;
}
