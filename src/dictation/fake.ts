import type { DictationApi, DictationStatus } from './api';

/**
 * Browser stand-in. Dictation needs the desktop app, so by default this
 * reports `supported: false`. E2E tests turn on a scripted fake with
 * `localStorage['typepad.fakeDictation'] = JSON.stringify({ mic, text, modelReady })`.
 */
interface FakeConfig {
  mic?: boolean;
  text?: string;
  modelReady?: boolean;
  /** Milliseconds the fake download takes. */
  downloadMs?: number;
}

const KEY = 'typepad.fakeDictation';

export class FakeDictation implements DictationApi {
  private recording = false;
  private cancelled = false;

  private config(): FakeConfig | null {
    try {
      return JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null');
    } catch {
      return null;
    }
  }

  private patch(p: Partial<FakeConfig>) {
    localStorage.setItem(KEY, JSON.stringify({ ...this.config(), ...p }));
  }

  async status(): Promise<DictationStatus> {
    const c = this.config();
    return { supported: !!c, modelReady: !!c?.modelReady, modelName: 'ggml-base.en.bin', modelBytes: 147_964_211, recording: this.recording };
  }

  async download(onProgress: (done: number, total: number) => void) {
    const total = 147_964_211;
    const steps = 10;
    const ms = this.config()?.downloadMs ?? 500;
    this.cancelled = false;
    for (let i = 0; i <= steps; i++) {
      if (this.cancelled) throw new Error('cancelled');
      onProgress(Math.round((total * i) / steps), total);
      await new Promise((r) => setTimeout(r, ms / steps));
    }
    this.patch({ modelReady: true });
  }

  async cancelDownload() {
    this.cancelled = true;
  }

  async start() {
    const c = this.config();
    if (!c?.modelReady) throw new Error("no-model: the speech model isn't downloaded yet");
    if (!c.mic) throw new Error('no-mic: no microphone found');
    if (this.recording) throw new Error('busy: already listening');
    this.recording = true;
  }

  async stop() {
    if (!this.recording) throw new Error('busy: not listening');
    this.recording = false;
    await new Promise((r) => setTimeout(r, 150));
    return this.config()?.text ?? '';
  }

  async cancel() {
    this.recording = false;
  }
}
