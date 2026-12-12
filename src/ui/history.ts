import type { NoteVersion } from '../backend';
import { h, clear } from './dom';
import { closeOverlay, showOverlay } from './overlays';

export interface HistoryDeps {
  title: string;
  current: string;
  versions: NoteVersion[];
  load(v: NoteVersion): Promise<string>;
  restore(text: string, v: NoteVersion): void;
  setUpSync(): void;
}

/** "Today 14:02", "Yesterday 09:15", "Mon 3 Dec 18:40" */
export function versionTime(ms: number, now = new Date()): string {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (day === today) return `Today ${time}`;
  if (day === today - 86_400_000) return `Yesterday ${time}`;
  const opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return `${d.toLocaleDateString(undefined, opts)} ${time}`;
}

/** Lines of `old` that are not in `now`, by index, so the preview can mark what changed. */
export function changedLines(old: string, now: string): Set<number> {
  const keep = new Set(now.split('\n'));
  const out = new Set<number>();
  old.split('\n').forEach((line, i) => {
    if (line.trim() && !keep.has(line)) out.add(i);
  });
  return out;
}

export function openHistory(d: HistoryDeps) {
  if (!d.versions.length) {
    const dlg = h(
      'div',
      { class: 'dialog' },
      h('h2', {}, 'No earlier versions yet'),
      h(
        'p',
        { class: 'note' },
        'Versions come from sync, which keeps a snapshot of your notes each time it runs. Turn on sync in Settings (a remote is optional: "local history only" works offline), then come back after a few edits.',
      ),
      h(
        'div',
        { class: 'actions' },
        h('button', { class: 'btn', onclick: () => closeOverlay() }, 'Close'),
        h('button', { class: 'btn primary', onclick: () => (closeOverlay(), d.setUpSync()) }, 'Set up sync'),
      ),
    );
    showOverlay(dlg);
    (dlg.querySelector('.btn.primary') as HTMLElement).focus();
    return;
  }

  const list = h('div', { class: 'history-list', role: 'listbox', 'aria-label': 'Versions' });
  const preview = h('pre', { class: 'history-preview', 'aria-live': 'polite' });
  const restoreBtn = h('button', { class: 'btn primary', disabled: true }, 'Restore this version');
  let selected: { v: NoteVersion; text: string } | null = null;
  let seq = 0;

  const select = async (i: number) => {
    const v = d.versions[i];
    [...list.children].forEach((c, j) => c.classList.toggle('sel', j === i));
    (list.children[i] as HTMLElement)?.focus();
    const mySeq = ++seq;
    restoreBtn.disabled = true;
    preview.textContent = 'Loading…';
    try {
      const text = await d.load(v);
      if (mySeq !== seq) return;
      selected = { v, text };
      clear(preview);
      const changed = changedLines(text, d.current);
      text.split('\n').forEach((line, j) => preview.append(h('div', { class: changed.has(j) ? 'chg' : '' }, line || ' ')));
      restoreBtn.disabled = text === d.current;
      restoreBtn.textContent = text === d.current ? 'Same as now' : 'Restore this version';
    } catch (err) {
      if (mySeq === seq) preview.textContent = `Couldn't load this version: ${err}`;
    }
  };

  d.versions.forEach((v, i) => {
    const item = h(
      'button',
      { class: 'history-item', role: 'option', onclick: () => void select(i) },
      h('span', { class: 'when' }, versionTime(v.time)),
      h('span', { class: 'what' }, v.label),
    );
    item.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') (e.preventDefault(), void select(Math.min(d.versions.length - 1, i + 1)));
      if (e.key === 'ArrowUp') (e.preventDefault(), void select(Math.max(0, i - 1)));
    });
    list.append(item);
  });

  restoreBtn.addEventListener('click', () => {
    if (!selected) return;
    closeOverlay();
    d.restore(selected.text, selected.v);
  });

  const dlg = h(
    'div',
    { class: 'dialog history', role: 'dialog', 'aria-label': 'Version history' },
    h('h2', {}, `History of “${d.title}”`),
    h('div', { class: 'history-body' }, list, preview),
    h(
      'div',
      { class: 'actions' },
      h('span', { class: 'note', style: 'flex:1' }, 'Highlighted lines differ from the note now. Restoring can be undone with Ctrl+Z.'),
      h('button', { class: 'btn', onclick: () => closeOverlay() }, 'Close'),
      restoreBtn,
    ),
  );
  showOverlay(dlg);
  void select(0);
}
