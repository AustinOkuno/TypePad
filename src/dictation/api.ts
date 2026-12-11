/** What the UI needs from the speech-to-text engine (Rust whisper.cpp, or a fake in the browser). */
export interface DictationStatus {
  /** False in the plain-browser build: dictation needs the desktop app. */
  supported: boolean;
  modelReady: boolean;
  modelName: string;
  modelBytes: number;
  recording: boolean;
}

export interface DictationApi {
  status(): Promise<DictationStatus>;
  /** Download the model once. `onProgress(done, total)`; total is 0 when unknown. */
  download(onProgress: (done: number, total: number) => void): Promise<void>;
  cancelDownload(): Promise<void>;
  /** Start listening. Rejects with a `no-mic:` / `no-model:` / `busy:` message. */
  start(): Promise<void>;
  /** Stop listening and return the transcript (may be empty). */
  stop(): Promise<string>;
  /** Stop listening and throw the audio away. */
  cancel(): Promise<void>;
}

export type DictationErrorCode = 'no-mic' | 'no-model' | 'busy' | 'cancelled' | 'other';

/** Split a backend error like `no-mic: no microphone found` into code and detail. */
export function parseDictationError(err: unknown): { code: DictationErrorCode; detail: string } {
  const msg = err instanceof Error ? err.message : String(err);
  const m = msg.match(/^(no-mic|no-model|busy|cancelled)(?::\s*(.*))?$/s);
  if (m) return { code: m[1] as DictationErrorCode, detail: m[2] ?? '' };
  return { code: 'other', detail: msg };
}
