import type { Backend } from './types';
import { MemoryBackend } from './memory';
import { TauriBackend } from './tauri';

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function createBackend(): Backend {
  return isTauri() ? new TauriBackend() : new MemoryBackend();
}

export type { Backend, Entry, NoteVersion, SearchHit, SyncInfo, SyncResult } from './types';
