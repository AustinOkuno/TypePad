import { Channel, invoke } from '@tauri-apps/api/core';
import type { DictationApi, DictationStatus } from './api';

/** Wrappers over src-tauri/src/dictation (cpal + whisper.cpp, all local). */
export class TauriDictation implements DictationApi {
  status() {
    return invoke<DictationStatus>('dictation_status');
  }
  download(onProgress: (done: number, total: number) => void) {
    const channel = new Channel<{ done: number; total: number }>();
    channel.onmessage = (p) => onProgress(p.done, p.total);
    return invoke<void>('dictation_download', { onProgress: channel });
  }
  cancelDownload() {
    return invoke<void>('dictation_cancel_download');
  }
  start() {
    return invoke<void>('dictation_start');
  }
  stop() {
    return invoke<string>('dictation_stop');
  }
  cancel() {
    return invoke<void>('dictation_cancel');
  }
}
