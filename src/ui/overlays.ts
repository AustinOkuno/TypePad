import { h, clear } from './dom';

let openOverlay: HTMLElement | null = null;

export function closeOverlay() {
  openOverlay?.remove();
  openOverlay = null;
}

export function hasOverlay() {
  return openOverlay !== null;
}

/** Show `content` centred over the app. Clicking the backdrop or Escape closes it. */
export function showOverlay(content: HTMLElement, onClose?: () => void): HTMLElement {
  closeOverlay();
  const overlay = h('div', { class: 'overlay' }, content);
  const close = () => {
    closeOverlay();
    onClose?.();
  };
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) close();
  });
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });
  document.body.append(overlay);
  openOverlay = overlay;
  return overlay;
}

/** Ask for a line of text. Resolves to null when cancelled. */
export function promptText(title: string, initial = '', opts: { placeholder?: string; okLabel?: string; type?: string } = {}): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      closeOverlay();
      resolve(v);
    };
    const input = h('input', { type: opts.type ?? 'text', value: initial, placeholder: opts.placeholder ?? '' });
    const form = h(
      'form',
      { class: 'dialog', onsubmit: (e: Event) => (e.preventDefault(), finish(input.value.trim())) },
      h('h2', {}, title),
      input,
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => finish(null) }, 'Cancel'),
        h('button', { type: 'submit', class: 'btn primary' }, opts.okLabel ?? 'OK'),
      ),
    );
    showOverlay(form, () => finish(null));
    input.focus();
    input.select();
  });
}

export function showInfo(title: string, body: HTMLElement) {
  const dlg = h(
    'div',
    { class: 'dialog', tabindex: '-1' },
    h('h2', {}, title),
    body,
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => closeOverlay() }, 'Close')),
  );
  showOverlay(dlg);
  (dlg.querySelector('.btn.primary') as HTMLElement).focus();
}

/**
 * The notes folder isn't where TypePad left it (moved or renamed in the file
 * manager). Ask, instead of quietly starting an empty folder that looks like
 * every note is gone.
 */
export function askMissingFolder(path: string, emptied = false): Promise<'pick' | 'new'> {
  return new Promise((resolve) => {
    const done = (v: 'pick' | 'new') => {
      closeOverlay();
      resolve(v);
    };
    const dlg = h(
      'div',
      { class: 'dialog missing-folder', tabindex: '-1', role: 'dialog', 'aria-label': 'Notes folder not found' },
      h('h2', {}, 'Notes folder not found'),
      h(
        'p',
        {},
        'Your notes were in ',
        h('code', {}, path),
        emptied ? ', but that folder is empty now.' : ', but that folder isn’t there anymore.',
        ' If you moved or renamed it, show TypePad where it is now. Your notes are fine.',
      ),
      h(
        'div',
        { class: 'actions' },
        h('button', { class: 'btn', onclick: () => done('new') }, 'Start a new empty folder'),
        h('button', { class: 'btn primary', onclick: () => done('pick') }, 'Find my notes folder…'),
      ),
    );
    showOverlay(dlg, () => resolve('pick'));
    (dlg.querySelector('.btn.primary') as HTMLElement).focus();
  });
}

// ---------- Palette ----------

export interface PaletteItem {
  label: string;
  hint?: string;
  group?: string;
  keywords?: string;
  run: () => void;
}

/** Score a fuzzy match: all query chars in order, bonus for word starts and contiguity. */
export function fuzzyScore(query: string, text: string): number {
  const q = query.toLowerCase().trim();
  if (!q) return 1;
  const t = text.toLowerCase();
  const direct = t.indexOf(q);
  if (direct !== -1) return 1000 - direct + (direct === 0 || t[direct - 1] === ' ' ? 200 : 0);
  let score = 0;
  let ti = 0;
  let streak = 0;
  for (const ch of q) {
    if (ch === ' ') continue;
    const found = t.indexOf(ch, ti);
    if (found === -1) return 0;
    streak = found === ti ? streak + 1 : 0;
    score += 1 + streak * 2 + (found === 0 || ' /-_'.includes(t[found - 1]) ? 4 : 0);
    ti = found + 1;
  }
  return score;
}

export function openPalette(items: PaletteItem[], placeholder = 'Type a command…', initialQuery = '') {
  const input = h('input', { type: 'text', placeholder, value: initialQuery, spellcheck: 'false' });
  const list = h('div', { class: 'items' });
  const box = h('div', { class: 'palette', role: 'dialog' }, input, list);
  let shown: PaletteItem[] = [];
  let sel = 0;

  const render = () => {
    const q = input.value;
    shown = items
      .map((it) => ({ it, s: fuzzyScore(q, `${it.label} ${it.keywords ?? ''} ${it.group ?? ''}`) }))
      // Keep loose fuzzy matches out once the query is specific enough.
      .filter((x) => x.s > 0 && (q.trim().length < 2 || x.s >= q.trim().length * 4))
      .sort((a, b) => b.s - a.s)
      .slice(0, 80)
      .map((x) => x.it);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    clear(list);
    if (!shown.length) list.append(h('div', { class: 'empty' }, 'No matches'));
    shown.forEach((it, i) => {
      const row = h(
        'div',
        { class: `item${i === sel ? ' sel' : ''}`, onmousemove: () => i !== sel && ((sel = i), highlight()), onclick: () => run(i) },
        it.group ? h('span', { class: 'group' }, it.group) : null,
        h('span', { class: 'label' }, it.label),
        it.hint ? h('span', { class: 'hint' }, it.hint) : null,
      );
      list.append(row);
    });
  };
  const highlight = () => {
    [...list.children].forEach((c, i) => c.classList.toggle('sel', i === sel));
    list.children[sel]?.scrollIntoView({ block: 'nearest' });
  };
  const run = (i: number) => {
    const it = shown[i];
    if (!it) return;
    closeOverlay();
    it.run();
  };
  input.addEventListener('input', () => ((sel = 0), render()));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') (sel = Math.min(shown.length - 1, sel + 1)), highlight(), e.preventDefault();
    else if (e.key === 'ArrowUp') (sel = Math.max(0, sel - 1)), highlight(), e.preventDefault();
    else if (e.key === 'Enter') run(sel), e.preventDefault();
  });
  render();
  showOverlay(box);
  input.focus();
}

// ---------- Context menu ----------

export interface MenuItem {
  label: string;
  danger?: boolean;
  run: () => void;
}

export function openMenu(x: number, y: number, items: (MenuItem | 'sep')[]) {
  closeMenu();
  const menu = h('div', { class: 'menu', role: 'menu' });
  for (const it of items) {
    if (it === 'sep') menu.append(h('div', { class: 'sep' }));
    else
      menu.append(
        h('button', { class: it.danger ? 'danger' : '', onclick: () => (closeMenu(), it.run()) }, it.label),
      );
  }
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(x, innerWidth - r.width - 8)}px`;
  menu.style.top = `${Math.min(y, innerHeight - r.height - 8)}px`;
  setTimeout(() => {
    document.addEventListener('mousedown', onDoc, true);
    document.addEventListener('keydown', onKey, true);
  });
  current = menu;
}

let current: HTMLElement | null = null;
const onDoc = (e: Event) => {
  if (current && !current.contains(e.target as Node)) closeMenu();
};
const onKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape') closeMenu();
};
export function closeMenu() {
  current?.remove();
  current = null;
  document.removeEventListener('mousedown', onDoc, true);
  document.removeEventListener('keydown', onKey, true);
}

// ---------- Toast ----------

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(message: string, action?: { label: string; run: () => void }, ms = 4000) {
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);
  const el = h(
    'div',
    { class: 'toast', role: 'status' },
    message,
    action ? h('button', { onclick: () => (el.remove(), action.run()) }, action.label) : null,
  );
  document.body.append(el);
  toastTimer = setTimeout(() => el.remove(), ms);
}
