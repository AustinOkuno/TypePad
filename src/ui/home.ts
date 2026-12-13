import type { Entry, SearchHit } from '../backend';
import { basename, dirname, stripExt } from '../backend/paths';
import { recentNotes, sortTree, type SortBy } from '../notesView';
import { h, clear, icon, isMod } from './dom';
import { openMenu } from './overlays';

/** What the files screen needs from the app. */
export interface HomeActions {
  open(path: string, focusText?: string): void;
  newNote(folder: string): void;
  newFolder(folder: string): void;
  rename(path: string): void;
  trash(path: string): void;
  move(from: string, toFolder: string): void;
  togglePin(path: string): void;
  search(query: string): Promise<SearchHit[]>;
  previews(paths: string[]): Promise<Record<string, string>>;
  folderChanged(folder: string): void;
  setLayout(layout: 'grid' | 'list'): void;
  openSettings(): void;
  openPalette(): void;
}

export interface HomeView {
  pinned: string[];
  sortBy: SortBy;
  showRecent: boolean;
  layout: 'grid' | 'list';
}

const RECENT_COUNT = 6;
const DRAG_TYPE = 'text/typepad-path';

/** Strip Markdown syntax so a tile shows the words, not the markup. */
export function previewText(md: string): string {
  return md
    .split('\n')
    .map((l) =>
      l
        .replace(/^\s*(#{1,6}\s|>\s?|[-*+]\s(\[[ xX]\]\s)?|\d+[.)]\s)/, '')
        .replace(/[*_~`]+/g, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'),
    )
    .filter((l) => l.trim())
    .join('\n')
    .slice(0, 280);
}

/** "Just now", "5 min ago", "Yesterday", "3 Dec". */
export function relativeTime(ms: number, now = Date.now()): string {
  if (!ms) return '';
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  const d = new Date(ms);
  const today = new Date(now);
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const yesterday = new Date(now - 86_400_000);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  if (d.getFullYear() !== today.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString(undefined, opts);
}

function countItems(e: Entry) {
  const n = e.children?.length ?? 0;
  return `${n} ${n === 1 ? 'item' : 'items'}`;
}

/**
 * The files screen: a grid (or list) of the folders and notes in one folder,
 * like a file manager. Click a folder to go in, click a note to write.
 */
export class Home {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private crumbsEl: HTMLElement;
  private searchInput: HTMLInputElement;
  private layoutBtn: HTMLButtonElement;
  private upBtn: HTMLButtonElement;
  private tree: Entry[] = [];
  private folder = '';
  private view: HomeView = { pinned: [], sortBy: 'name', showRecent: true, layout: 'grid' };
  /** Preview text per path, with the modified time it was read at. */
  private previews = new Map<string, { at: number; text: string }>();
  private renderSeq = 0;
  /** Where the app puts its quiet status badges (sync). */
  readonly statusSlot = h('div', { class: 'home-status' });
  /** Path to keep focused across re-renders (after a move, rename, return from a note). */
  private focusPath = '';

  constructor(private actions: HomeActions) {
    this.crumbsEl = h('nav', { class: 'crumbs', 'aria-label': 'Folder path' });
    this.searchInput = h('input', {
      type: 'search',
      placeholder: 'Search all notes',
      spellcheck: 'false',
      'aria-label': 'Search all notes',
      oninput: () => void this.render(),
      onkeydown: (e: KeyboardEvent) => this.onSearchKey(e),
    });
    this.upBtn = this.btn('up', 'Up one folder (Backspace)', () => this.goUp());
    this.layoutBtn = this.btn('list', 'Show as list', () => this.actions.setLayout(this.view.layout === 'grid' ? 'list' : 'grid'));
    this.body = h('div', { class: 'home-body', tabindex: '-1' });
    this.body.addEventListener('contextmenu', (e) => {
      if ((e.target as HTMLElement).closest('.tile')) return;
      e.preventDefault();
      openMenu(e.clientX, e.clientY, [
        { label: 'New note', run: () => this.actions.newNote(this.folder) },
        { label: 'New folder', run: () => this.actions.newFolder(this.folder) },
      ]);
    });
    this.body.addEventListener('keydown', (e) => this.onKey(e));
    this.el = h(
      'section',
      { class: 'home', 'aria-label': 'Files' },
      h(
        'header',
        { class: 'home-bar' },
        this.upBtn,
        this.crumbsEl,
        this.statusSlot,
        h('div', { class: 'home-search' }, icon('search', 14), this.searchInput),
        this.layoutBtn,
        this.btn('folderPlus', 'New folder (Ctrl+Shift+N)', () => this.actions.newFolder(this.folder)),
        h(
          'button',
          { class: 'btn primary new-note', title: 'New note (Ctrl+N)', onclick: () => this.actions.newNote(this.folder) },
          icon('plus', 15),
          'New note',
        ),
        this.btn('command', 'Command palette (Ctrl+Shift+P)', () => this.actions.openPalette()),
        this.btn('settings', 'Settings (Ctrl+,)', () => this.actions.openSettings()),
      ),
      this.body,
    );
  }

  private btn(name: string, title: string, run: () => void) {
    return h('button', { class: 'icon-btn', title, 'aria-label': title, onclick: run }, icon(name, 18));
  }

  get currentFolder() {
    return this.folder;
  }

  setTree(tree: Entry[]) {
    this.tree = tree;
    // The folder may have been renamed, moved or trashed (here or by sync).
    if (this.folder && !this.findFolder(this.folder)) this.folder = '';
    void this.render();
  }

  setView(view: HomeView) {
    this.view = view;
    this.layoutBtn.replaceChildren(icon(view.layout === 'grid' ? 'list' : 'grid', 18));
    this.layoutBtn.title = view.layout === 'grid' ? 'Show as list' : 'Show as grid';
    void this.render();
  }

  setFolder(folder: string, focusPath = '') {
    this.folder = this.findFolder(folder) ? folder : '';
    this.focusPath = focusPath;
    this.searchInput.value = '';
    this.actions.folderChanged(this.folder);
    void this.render();
  }

  /** Focus the tile for `path` (or the first tile) so the keyboard works right away. */
  focus(path = this.focusPath) {
    const tiles = this.tiles();
    // With no tile asked for, focus the grid itself so nothing looks selected
    // until the first arrow key.
    const target = path ? tiles.find((t) => t.dataset.path === path) : undefined;
    (target ?? this.body).focus({ preventScroll: false });
  }

  focusSearch() {
    this.searchInput.focus();
    this.searchInput.select();
  }

  private findFolder(path: string): Entry[] | null {
    if (!path) return this.tree;
    let list = this.tree;
    for (const part of path.split('/')) {
      const next = list.find((e) => e.isDir && e.name === part);
      if (!next) return null;
      list = next.children ?? [];
    }
    return list;
  }

  private goUp() {
    if (!this.folder) return;
    this.setFolder(dirname(this.folder), this.folder);
  }

  // ---------- Rendering ----------

  private async render() {
    const seq = ++this.renderSeq;
    this.renderCrumbs();
    this.upBtn.disabled = !this.folder;
    this.el.classList.toggle('list-layout', this.view.layout === 'list');
    const q = this.searchInput.value.trim();
    if (q) return this.renderSearch(q, seq);

    const entries = sortTree(this.findFolder(this.folder) ?? [], this.view.sortBy);
    const folders = entries.filter((e) => e.isDir);
    const notes = entries.filter((e) => !e.isDir);
    const all = new Map<string, Entry>();
    const index = (list: Entry[]) => list.forEach((e) => (e.isDir ? index(e.children ?? []) : all.set(e.path, e)));
    index(this.tree);
    const atTop = !this.folder;
    const pinned = atTop ? this.view.pinned.map((p) => all.get(p)).filter((e): e is Entry => !!e) : [];
    // Recent surfaces notes buried in folders; root notes are already listed below,
    // so they are left out to avoid showing the same tile twice.
    const shown = new Set([...this.view.pinned, ...notes.map((e) => e.path)]);
    const recent =
      atTop && this.view.showRecent && all.size > RECENT_COUNT
        ? recentNotes(this.tree, RECENT_COUNT, shown)
        : [];
    const listed = notes.filter((e) => !(atTop && this.view.pinned.includes(e.path)));

    const stale = [...pinned, ...recent, ...listed].filter((e) => this.previews.get(e.path)?.at !== e.modified);
    if (stale.length) {
      const got = await this.actions.previews(stale.map((e) => e.path)).catch(() => ({}) as Record<string, string>);
      for (const e of stale) this.previews.set(e.path, { at: e.modified, text: got[e.path] ?? '' });
      if (seq !== this.renderSeq) return;
    }

    const hadFocus = this.el.contains(document.activeElement) && document.activeElement !== this.searchInput;
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.path ?? this.focusPath;
    clear(this.body);
    const section = (label: string, list: Entry[], showWhere = false) => {
      if (!list.length) return;
      this.body.append(
        h('h2', { class: 'home-section' }, label),
        h('div', { class: 'tiles' }, ...list.map((e) => this.tile(e, showWhere))),
      );
    };
    section('Pinned', pinned, true);
    section('Recent', recent, true);
    section('Folders', folders);
    section(pinned.length || recent.length || folders.length ? 'Notes' : '', listed);
    if (!folders.length && !notes.length) this.body.append(this.emptyState());
    if (hadFocus || this.focusPath) {
      this.focus(focused);
      this.focusPath = '';
    }
  }

  private renderCrumbs() {
    clear(this.crumbsEl);
    const parts = this.folder ? this.folder.split('/') : [];
    const crumb = (label: string, path: string, isLast: boolean) => {
      const el = h(
        'button',
        { class: `crumb${isLast ? ' current' : ''}`, onclick: () => this.setFolder(path), 'aria-current': isLast ? 'page' : undefined },
        path ? label : h('span', { class: 'crumb-home' }, icon('home', 15), label),
      );
      this.allowDrop(el, path);
      return el;
    };
    this.crumbsEl.append(crumb('Notes', '', !parts.length));
    parts.forEach((name, i) => {
      this.crumbsEl.append(h('span', { class: 'crumb-sep' }, icon('chevron', 12)));
      this.crumbsEl.append(crumb(name, parts.slice(0, i + 1).join('/'), i === parts.length - 1));
    });
  }

  private emptyState() {
    return h(
      'div',
      { class: 'home-empty' },
      h('div', { class: 'home-empty-title' }, this.folder ? 'This folder is empty' : 'No notes yet'),
      h('div', { class: 'home-empty-hint' }, 'Start a note, or make a folder to keep things together. You can drag notes onto folders later.'),
      h(
        'div',
        { class: 'home-empty-actions' },
        h('button', { class: 'btn primary', onclick: () => this.actions.newNote(this.folder) }, 'New note'),
        h('button', { class: 'btn', onclick: () => this.actions.newFolder(this.folder) }, 'New folder'),
      ),
    );
  }

  private tile(e: Entry, showWhere: boolean) {
    const pinned = !e.isDir && this.view.pinned.includes(e.path);
    const where = dirname(e.path);
    const name = e.isDir ? e.name : stripExt(e.name);
    const meta = e.isDir ? countItems(e) : relativeTime(e.modified);
    const art = e.isDir
      ? h('div', { class: 'tile-art folder-art' }, icon('folder', 44))
      : h('div', { class: 'tile-art page-art' }, h('div', { class: 'page-text' }, previewText(this.previews.get(e.path)?.text ?? '')));
    const el = h(
      'div',
      {
        class: `tile ${e.isDir ? 'is-folder' : 'is-note'}`,
        role: 'button',
        tabindex: '0',
        draggable: 'true',
        title: e.path,
        dataset: { path: e.path, kind: e.isDir ? 'folder' : 'note' },
        'aria-label': `${e.isDir ? 'Folder' : 'Note'} ${name}`,
      },
      art,
      h(
        'div',
        { class: 'tile-label' },
        h('span', { class: 'tile-name' }, name),
        pinned ? h('span', { class: 'tile-pin', title: 'Pinned' }, icon('pin', 12)) : null,
      ),
      h('div', { class: 'tile-meta' }, showWhere && where ? `${where} · ${meta}` : meta),
    );
    el.addEventListener('click', () => this.activate(e));
    el.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      el.focus();
      openMenu(ev.clientX, ev.clientY, [
        { label: 'Open', run: () => this.activate(e) },
        ...(e.isDir
          ? [{ label: 'New note in here', run: () => this.actions.newNote(e.path) }]
          : [{ label: pinned ? 'Unpin' : 'Pin to top', run: () => this.actions.togglePin(e.path) }]),
        { label: 'Rename…', run: () => this.actions.rename(e.path) },
        ...(where && !showWhere ? [{ label: 'Move up a folder', run: () => this.actions.move(e.path, dirname(where)) }] : []),
        'sep',
        { label: 'Move to trash', danger: true, run: () => this.actions.trash(e.path) },
      ]);
    });
    el.addEventListener('dragstart', (ev) => {
      ev.dataTransfer?.setData(DRAG_TYPE, e.path);
      if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
      el.classList.add('dragging');
      this.el.classList.add('is-dragging');
    });
    el.addEventListener('dragend', () => {
      el.classList.remove('dragging');
      this.el.classList.remove('is-dragging');
    });
    if (e.isDir) this.allowDrop(el, e.path);
    return el;
  }

  private activate(e: Entry) {
    if (e.isDir) this.setFolder(e.path);
    else this.actions.open(e.path);
  }

  /** Make `el` accept dragged notes/folders, moving them into `folder`. */
  private allowDrop(el: HTMLElement, folder: string) {
    el.addEventListener('dragover', (ev) => {
      if (!ev.dataTransfer?.types.includes(DRAG_TYPE)) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = 'move';
      el.classList.add('drop-target');
    });
    el.addEventListener('dragleave', () => el.classList.remove('drop-target'));
    el.addEventListener('drop', (ev) => {
      ev.preventDefault();
      el.classList.remove('drop-target');
      const from = ev.dataTransfer?.getData(DRAG_TYPE);
      if (!from || from === folder || folder.startsWith(from + '/') || dirname(from) === folder) return;
      this.focusPath = from.replace(/^.*\//, folder ? `${folder}/` : '');
      this.actions.move(from, folder);
    });
  }

  // ---------- Search ----------

  private async renderSearch(q: string, seq: number) {
    const hits = await this.actions.search(q);
    if (seq !== this.renderSeq) return;
    clear(this.body);
    if (!hits.length) {
      this.body.append(h('div', { class: 'home-empty' }, h('div', { class: 'home-empty-title' }, `Nothing matches “${q}”`)));
      return;
    }
    const byNote = new Map<string, SearchHit[]>();
    for (const hit of hits) byNote.set(hit.path, [...(byNote.get(hit.path) ?? []), hit]);
    this.body.append(h('h2', { class: 'home-section' }, `${byNote.size} ${byNote.size === 1 ? 'note' : 'notes'}`));
    const list = h('div', { class: 'results' });
    for (const [path, list2] of byNote) {
      const lines = list2.filter((x) => x.line).slice(0, 3);
      list.append(
        h(
          'button',
          {
            class: 'result',
            dataset: { path },
            onclick: () => this.actions.open(path, lines.length ? q : undefined),
          },
          h('div', { class: 'result-name' }, icon('file', 15), stripExt(basename(path)), dirname(path) ? h('span', { class: 'result-where' }, dirname(path)) : null),
          ...lines.map((x) => h('div', { class: 'result-line' }, ...mark(x.snippet, q))),
        ),
      );
    }
    this.body.append(list);
  }

  private onSearchKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      this.searchInput.value = '';
      void this.render();
      this.focus();
    } else if (e.key === 'Enter') {
      (this.body.querySelector('.result') as HTMLElement | null)?.click();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      (this.body.querySelector('.result, .tile') as HTMLElement | null)?.focus();
    }
  }

  // ---------- Keyboard ----------

  private tiles(): HTMLElement[] {
    return [...this.body.querySelectorAll<HTMLElement>('.tile, .result')];
  }

  private onKey(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    const path = target.dataset?.path;
    if (e.key === 'Backspace' || (e.altKey && e.key === 'ArrowUp')) {
      e.preventDefault();
      return this.goUp();
    }
    if (!path) {
      if (e.key.startsWith('Arrow') && !isMod(e)) {
        e.preventDefault();
        this.tiles()[0]?.focus();
      }
      return;
    }
    if (e.key === 'F2') return (e.preventDefault(), this.actions.rename(path));
    if (e.key === 'Delete') return (e.preventDefault(), this.actions.trash(path));
    if (e.key === 'Enter' || e.key === ' ') return (e.preventDefault(), target.click());
    if (isMod(e)) return;
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = dirs[e.key];
    if (!d) return;
    e.preventDefault();
    const tiles = this.tiles();
    const i = tiles.indexOf(target);
    let next: HTMLElement | undefined;
    if (d[0]) next = tiles[i + d[0]];
    else {
      // Up/down: nearest tile in the next/previous row, by horizontal centre.
      const r = target.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const candidates = tiles
        .map((t) => ({ t, r: t.getBoundingClientRect() }))
        .filter(({ r: o }) => (d[1] > 0 ? o.top > r.top + 4 : o.top < r.top - 4));
      const rowTop = d[1] > 0 ? Math.min(...candidates.map((c) => c.r.top)) : Math.max(...candidates.map((c) => c.r.top));
      next = candidates
        .filter((c) => Math.abs(c.r.top - rowTop) < 4)
        .sort((a, b) => Math.abs(a.r.left + a.r.width / 2 - cx) - Math.abs(b.r.left + b.r.width / 2 - cx))[0]?.t;
    }
    next?.focus();
  }
}

function mark(text: string, q: string): (string | Node)[] {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i === -1) return [text];
  return [text.slice(0, i), h('mark', {}, text.slice(i, i + q.length)), text.slice(i + q.length)];
}
