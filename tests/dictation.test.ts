import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { buildExtensions } from '../src/editor/extensions';
import { DictationController } from '../src/dictation/controller';
import { parseDictationError, type DictationApi, type DictationStatus } from '../src/dictation/api';
import { fitDictation, formatBytes, formatElapsed } from '../src/dictation/text';
import { FakeDictation } from '../src/dictation/fake';

describe('fitDictation', () => {
  it('capitalises at the start of a paragraph or sentence', () => {
    expect(fitDictation('', 'hello world', '')).toBe('Hello world');
    expect(fitDictation('Done.', 'next one', '')).toBe(' Next one');
    expect(fitDictation('Really? ', 'yes', '')).toBe('Yes');
  });
  it('adds a space between words but not before punctuation', () => {
    expect(fitDictation('I said', 'hello', '')).toBe(' hello');
    expect(fitDictation('I said ', 'hello', '')).toBe('hello');
    expect(fitDictation('word', ', and more', '')).toBe(', and more');
  });
  it('separates from a following word', () => {
    expect(fitDictation('', 'big', 'dog')).toBe('Big ');
    expect(fitDictation('a ', 'big', ' dog')).toBe('big');
    expect(fitDictation('a ', 'big', '.')).toBe('big');
  });
  it('tidies whitespace and ignores empty text', () => {
    expect(fitDictation('', '  two   spaces  ', '')).toBe('Two spaces');
    expect(fitDictation('x', '   ', '')).toBe('');
  });
});

describe('helpers', () => {
  it('parses backend error codes', () => {
    expect(parseDictationError('no-mic: no microphone found')).toEqual({ code: 'no-mic', detail: 'no microphone found' });
    expect(parseDictationError(new Error('no-model: missing'))).toEqual({ code: 'no-model', detail: 'missing' });
    expect(parseDictationError('cancelled')).toEqual({ code: 'cancelled', detail: '' });
    expect(parseDictationError('boom')).toEqual({ code: 'other', detail: 'boom' });
  });
  it('formats sizes and times', () => {
    expect(formatBytes(147_964_211)).toBe('148 MB');
    expect(formatBytes(1_500_000_000)).toBe('1.5 GB');
    expect(formatBytes(2_000)).toBe('2 KB');
    expect(formatElapsed(7_900)).toBe('0:07');
    expect(formatElapsed(83_000)).toBe('1:23');
  });
});

class StubApi implements DictationApi {
  status_: DictationStatus = { supported: true, modelReady: true, modelName: 'm', modelBytes: 100, recording: false };
  startError: string | null = null;
  text = 'hello from the mic';
  calls: string[] = [];
  async status() {
    return this.status_;
  }
  async download(onProgress: (d: number, t: number) => void) {
    this.calls.push('download');
    onProgress(50, 100);
    onProgress(100, 100);
    this.status_.modelReady = true;
  }
  async cancelDownload() {
    this.calls.push('cancelDownload');
  }
  async start() {
    this.calls.push('start');
    if (this.startError) throw this.startError;
  }
  async stop() {
    this.calls.push('stop');
    return this.text;
  }
  async cancel() {
    this.calls.push('cancel');
  }
}

describe('DictationController', () => {
  let editor: Editor;
  let api: StubApi;
  let ctl: DictationController;

  beforeEach(() => {
    editor = new Editor({ element: document.createElement('div'), extensions: buildExtensions(), contentType: 'markdown', content: 'Dear Sam,' });
    api = new StubApi();
    ctl = new DictationController(api, () => editor);
    document.body.append(ctl.el);
  });
  afterEach(() => {
    editor.destroy();
    ctl.el.remove();
    document.querySelectorAll('.toast, .overlay').forEach((e) => e.remove());
    vi.useRealTimers();
  });

  it('records, then inserts the transcript at the cursor', async () => {
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    await ctl.toggle();
    expect(ctl.state).toBe('listening');
    expect(ctl.el.hidden).toBe(false);
    expect(ctl.el.textContent).toMatch(/^Listening 0:0\d$/);
    await ctl.toggle();
    expect(ctl.state).toBe('idle');
    expect(ctl.el.hidden).toBe(true);
    expect(editor.getMarkdown().trim()).toBe('Dear Sam, hello from the mic');
    expect(api.calls).toEqual(['start', 'stop']);
  });

  it('replaces a selection', async () => {
    editor.commands.setTextSelection({ from: 6, to: 9 });
    await ctl.toggle();
    api.text = 'Alex';
    await ctl.toggle();
    expect(editor.getMarkdown().trim()).toBe('Dear Alex,');
  });

  it('degrades gracefully with no microphone', async () => {
    api.startError = 'no-mic: no microphone found';
    await ctl.toggle();
    expect(ctl.state).toBe('idle');
    expect(ctl.el.hidden).toBe(true);
    expect(document.querySelector('.toast')?.textContent).toContain('No microphone found');
  });

  it('says so when the app is not the desktop build', async () => {
    api.status_.supported = false;
    await ctl.toggle();
    expect(api.calls).toEqual([]);
    expect(document.querySelector('.toast')?.textContent).toContain('desktop app');
  });

  it('asks before downloading the model, and does nothing on "Not now"', async () => {
    api.status_.modelReady = false;
    const pending = ctl.toggle();
    await vi.waitFor(() => expect(document.querySelector('.dictation-dialog')).not.toBeNull());
    expect(document.querySelector('.dictation-dialog')!.textContent).toContain('one-time 1 KB download');
    (document.querySelector('.dictation-dialog .btn:not(.primary)') as HTMLElement).click();
    await pending;
    expect(api.calls).toEqual([]);
    expect(ctl.state).toBe('idle');
  });

  it('downloads the model with progress, then starts listening', async () => {
    api.status_.modelReady = false;
    const pending = ctl.toggle();
    await vi.waitFor(() => expect(document.querySelector('.dictation-dialog .btn.primary')).not.toBeNull());
    (document.querySelector('.dictation-dialog .btn.primary') as HTMLElement).click();
    await pending;
    expect(api.calls).toEqual(['download', 'start']);
    expect(ctl.state).toBe('listening');
    expect(document.querySelector('.overlay')).toBeNull();
  });

  it('cancel throws the recording away', async () => {
    await ctl.toggle();
    await ctl.cancel();
    expect(ctl.state).toBe('idle');
    expect(api.calls).toEqual(['start', 'cancel']);
    expect(editor.getMarkdown().trim()).toBe('Dear Sam,');
  });

  it('will not dictate with no note open', async () => {
    editor.setEditable(false);
    await ctl.toggle();
    expect(api.calls).toEqual([]);
  });
});

describe('FakeDictation (browser build)', () => {
  afterEach(() => localStorage.removeItem('typepad.fakeDictation'));
  it('is unsupported unless a test turns it on', async () => {
    expect((await new FakeDictation().status()).supported).toBe(false);
    localStorage.setItem('typepad.fakeDictation', JSON.stringify({ mic: false, modelReady: true }));
    const fake = new FakeDictation();
    expect((await fake.status()).supported).toBe(true);
    await expect(fake.start()).rejects.toThrow(/^no-mic/);
  });
});
