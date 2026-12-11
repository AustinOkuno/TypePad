import type { Editor } from '@tiptap/core';
import { h } from '../ui/dom';
import { closeOverlay, showOverlay, toast } from '../ui/overlays';
import { parseDictationError, type DictationApi } from './api';
import { fitDictation, formatBytes, formatElapsed } from './text';

type Phase = 'idle' | 'preparing' | 'downloading' | 'listening' | 'transcribing';

/**
 * Ctrl+Shift+D toggles dictation. The first time, it offers to download the
 * speech model with a progress bar. While listening, a red indicator sits in
 * the status bar; stopping transcribes locally and inserts at the cursor.
 */
export class DictationController {
  readonly el: HTMLButtonElement;
  private phase: Phase = 'idle';
  private startedAt = 0;
  private ticker: ReturnType<typeof setInterval> | undefined;

  constructor(
    private api: DictationApi,
    private editor: () => Editor,
  ) {
    this.el = h('button', { class: 'dictation-indicator', hidden: true, onclick: () => void this.toggle() });
  }

  get state(): Phase {
    return this.phase;
  }

  async toggle() {
    if (this.phase === 'listening') return this.stop();
    if (this.phase !== 'idle') return;
    this.phase = 'preparing';
    try {
      await this.begin();
    } finally {
      if (this.phase === 'preparing' || this.phase === 'downloading') this.setPhase('idle');
    }
  }

  /** Stop listening and throw the recording away. */
  async cancel() {
    if (this.phase !== 'listening') return;
    this.setPhase('idle');
    await this.api.cancel().catch(() => {});
    toast('Dictation cancelled', undefined, 1500);
  }

  private async begin() {
    if (!this.editor().isEditable) return toast('Open or create a note first, then dictate.');
    const status = await this.api.status().catch(() => null);
    if (!status?.supported) return toast('Dictation works in the TypePad desktop app.');
    if (!status.modelReady) {
      const ok = await this.confirmDownload(status.modelBytes);
      if (!ok || !(await this.download())) return;
    }
    try {
      await this.api.start();
    } catch (err) {
      const { code, detail } = parseDictationError(err);
      if (code === 'no-mic') toast('No microphone found. Plug one in or check Sound settings, then try again.', undefined, 6000);
      else if (code === 'no-model') toast("The speech model isn't ready. Try again to download it.");
      else toast(`Couldn't start dictation: ${detail}`);
      return;
    }
    this.startedAt = Date.now();
    this.setPhase('listening');
  }

  private async stop() {
    this.setPhase('transcribing');
    let text = '';
    try {
      text = await this.api.stop();
    } catch (err) {
      toast(`Dictation failed: ${parseDictationError(err).detail}`);
    }
    this.setPhase('idle');
    if (text.trim()) this.insert(text);
    else toast("Didn't catch any words. Try again a little closer to the mic.", undefined, 3000);
  }

  /** Insert at the cursor (replacing a selection), with sensible spacing. */
  insert(text: string) {
    const ed = this.editor();
    if (!ed.isEditable) return;
    const { from, to, $from, $to } = ed.state.selection;
    const before = $from.parent.textBetween(0, $from.parentOffset, undefined, ' ');
    const after = $to.parent.textBetween($to.parentOffset, $to.parent.content.size, undefined, ' ');
    const fitted = fitDictation(before, text, after);
    if (!fitted) return;
    ed.view.dispatch(ed.state.tr.insertText(fitted, from, to).scrollIntoView());
    ed.view.focus();
  }

  private confirmDownload(bytes: number): Promise<boolean> {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v: boolean) => {
        if (done) return;
        done = true;
        closeOverlay();
        resolve(v);
      };
      const dlg = h(
        'div',
        { class: 'dialog dictation-dialog', tabindex: '-1' },
        h('h2', {}, 'Set up dictation'),
        h(
          'p',
          {},
          `Dictation runs entirely on this computer, so your words never leave it. It needs a one-time ${formatBytes(bytes)} download of the speech model.`,
        ),
        h(
          'div',
          { class: 'actions' },
          h('button', { class: 'btn', onclick: () => finish(false) }, 'Not now'),
          h('button', { class: 'btn primary', onclick: () => finish(true) }, 'Download'),
        ),
      );
      showOverlay(dlg, () => finish(false));
      (dlg.querySelector('.btn.primary') as HTMLElement).focus();
    });
  }

  /** Download with a progress dialog. Resolves true when the model is ready. */
  private async download(): Promise<boolean> {
    this.setPhase('downloading');
    const bar = h('progress', { max: 1, value: 0 }) as HTMLProgressElement;
    const label = h('span', { class: 'dictation-progress-label' }, 'Starting…');
    let cancelled = false;
    const cancel = () => {
      cancelled = true;
      void this.api.cancelDownload();
    };
    const dlg = h(
      'div',
      { class: 'dialog dictation-dialog', tabindex: '-1' },
      h('h2', {}, 'Downloading speech model'),
      bar,
      label,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => (cancel(), closeOverlay()) }, 'Cancel')),
    );
    showOverlay(dlg, cancel);
    dlg.focus();
    try {
      await this.api.download((done, total) => {
        if (total > 0) {
          bar.value = done / total;
          label.textContent = `${formatBytes(done)} of ${formatBytes(total)} (${Math.floor((done / total) * 100)}%)`;
        } else {
          bar.removeAttribute('value');
          label.textContent = formatBytes(done);
        }
      });
    } catch (err) {
      closeOverlay();
      if (!cancelled && parseDictationError(err).code !== 'cancelled') toast(`Couldn't download the speech model: ${parseDictationError(err).detail}`, undefined, 6000);
      return false;
    }
    closeOverlay();
    if (cancelled) return false;
    toast('Speech model ready. Listening now.', undefined, 2000);
    return true;
  }

  private setPhase(phase: Phase) {
    this.phase = phase;
    clearInterval(this.ticker);
    const el = this.el;
    el.hidden = phase !== 'listening' && phase !== 'transcribing';
    el.className = `dictation-indicator ${phase}`;
    el.disabled = phase === 'transcribing';
    document.documentElement.toggleAttribute('data-dictating', phase === 'listening');
    if (phase === 'listening') {
      el.title = 'Stop dictation (Ctrl+Shift+D)';
      const render = () => (el.textContent = `Listening ${formatElapsed(Date.now() - this.startedAt)}`);
      render();
      this.ticker = setInterval(render, 500);
    } else if (phase === 'transcribing') {
      el.title = 'Turning your speech into text on this computer';
      el.textContent = 'Transcribing…';
    }
  }
}
