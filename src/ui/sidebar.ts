import type { Entry, SearchHit } from '../backend';
import { stripExt, dirname } from '../backend/paths';
import { h, clear, icon } from './dom';
import { openMenu } from './overlays';
import { recentNotes, sortTree, type SortBy } from '../notesView';

export interface SidebarView {
  pinned: string[];
  sortBy: SortBy;
  showRecent: boolean;
}

const RECENT_COUNT = 5;

export interface SidebarActions {
  /** Open a note; `focusText` selects its first occurrence (from search). */
  open(path: string, focusText?: string): void;
  newNote(folder: string): void;
  newFolder(parent: string): void;
  rename(path: string): void;
  trash(path: string): void;
  move(from: string, toFolder: string): void;
  search(query: string): Promise<SearchHit[]>;
  toggleFolder(path: string, open: boolean): void;
  openSettings(): void;
  openPalette(): void;
  togglePin(path: string): void;
}

export class Sidebar {
  readonly el: HTMLElement;
  private treeEl: HTMLElement;
  private searchInput: HTMLInputElement;
  private footEl: HTMLElement;
  private tree: Entry[] = [];
  private active = '';
  private expanded: Set<string>;
  private searchSeq = 0;
  private view: SidebarView = { pinned: [], sortBy: 'name', showRecent: true };

  constructor(private actions: SidebarActions, expanded: string[]) {
    this.expanded = new Set(expanded);
    this.searchInput = h('input', {
      type: 'text',
      placeholder: 'Search notes',
      spellcheck: 'false',
      'aria-label': 'Search notes',
      oninput: () => this.runSearch(),
      onkeydown: (e: KeyboardEvent) => this.onSearchKey(e),
    });
    this.treeEl = h('div', { class: 'tree', role: 'tree' });
    this.treeEl.addEventListener('contextmenu', (e) => {
      if (e.target === this.treeEl) {
        e.preventDefault();
        this.rootMenu(e.clientX, e.clientY);
      }
    });
    this.allowDrop(this.treeEl, '');
    this.footEl = h('div', { class: 'sidebar-foot' });
    this.el = h(
      'aside',
      { class: 'sidebar' },
      h(
        'div',
        { class: 'sidebar-head' },
        h('span', { class: 'brand' }, 'Notes'),
        this.btn('plus', 'New note (Ctrl+N)', () => this.actions.newNote(this.activeFolder())),
        this.btn('folderPlus', 'New folder', () => this.actions.newFolder(this.activeFolder())),
        this.btn('command', 'Command palette (Ctrl+Shift+P)', () => this.actions.openPalette()),
        this.btn('settings', 'Settings (Ctrl+,)', () => this.actions.openSettings()),
      ),
      h('div', { class: 'search' }, icon('search', 14), this.searchInput),
      this.treeEl,
      this.footEl,
    );
  }

  private btn(name: string, title: string, run: () => void) {
    return h('button', { class: 'icon-btn', title, 'aria-label': title, onclick: run }, icon(name));
  }

  focusSearch() {
    this.searchInput.focus();
    this.searchInput.select();
  }

  setFooter(text: string) {
    this.footEl.textContent = text;
    this.footEl.title = text;
  }

  setTree(tree: Entry[]) {
    this.tree = tree;
    if (!this.searchInput.value) this.render();
  }

  setView(view: SidebarView) {
    this.view = view;
    if (!this.searchInput.value) this.render();
  }

  setActive(path: string) {
    this.active = path;
    // Make sure the active note is visible.
    for (let d = dirname(path); d; d = dirname(d)) this.expanded.add(d);
    if (!this.searchInput.value) this.render();
  }

  /** Folder that "new note" should go in: the active note's folder. */
  activeFolder() {
    return dirname(this.active);
  }

  private render() {
    const scroll = this.treeEl.scrollTop;
    clear(this.treeEl);
    if (!this.tree.length) {
      this.treeEl.append(h('div', { class: 'tree-empty' }, 'No notes yet.', h('br'), 'Press Ctrl+N to start one.'));
    }
    const notes = new Map<string, Entry>();
    const index = (list: Entry[]) => list.forEach((e) => (e.isDir ? index(e.children ?? []) : notes.set(e.path, e)));
    index(this.tree);
    const pinned = this.view.pinned.map((p) => notes.get(p)).filter((e): e is Entry => !!e);
    const recent = this.view.showRecent && notes.size > RECENT_COUNT ? recentNotes(this.tree, RECENT_COUNT, this.view.pinned) : [];
    const section = (label: string, list: Entry[]) => {
      if (!list.length) return;
      this.treeEl.append(h('div', { class: 'tree-section' }, label));
      for (const e of list) this.treeEl.append(this.row(e, 0, true));
    };
    section('Pinned', pinned);
    section('Recent', recent);
    if (pinned.length || recent.length) this.treeEl.append(h('div', { class: 'tree-section' }, 'All notes'));
    const walk = (entries: Entry[], depth: number) => {
      for (const e of entries) {
        this.treeEl.append(this.row(e, depth));
        if (e.isDir && this.expanded.has(e.path)) walk(e.children ?? [], depth + 1);
      }
    };
    walk(sortTree(this.tree, this.view.sortBy), 0);
    this.treeEl.scrollTop = scroll;
  }

  private row(e: Entry, depth: number, shortcut = false) {
    const open = e.isDir && this.expanded.has(e.path);
    const pinned = !e.isDir && this.view.pinned.includes(e.path);
    const folder = dirname(e.path);
    const row = h(
      'div',
      {
        class: `tree-row${e.isDir ? ' dir' : ''}${open ? ' open' : ''}${e.path === this.active ? ' active' : ''}`,
        role: 'treeitem',
        title: e.path,
        draggable: 'true',
        dataset: { path: e.path },
        style: `padding-left:${8 + depth * 14}px`,
      },
      e.isDir ? h('span', { class: 'chev' }, icon('chevron', 12)) : h('span', { style: 'width:12px' }),
      icon(e.isDir ? 'folder' : 'file', 15),
      h('span', { class: 'name' }, e.isDir ? e.name : stripExt(e.name)),
      shortcut && folder ? h('span', { class: 'where' }, folder) : null,
      pinned && !shortcut ? h('span', { class: 'pin', title: 'Pinned' }, '•') : null,
    );
    if (e.isDir) row.setAttribute('aria-expanded', String(open));
    row.addEventListener('click', () => {
      if (e.isDir) this.toggle(e.path);
      else this.actions.open(e.path);
    });
    row.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.entryMenu(e, ev.clientX, ev.clientY);
    });
    row.addEventListener('dragstart', (ev) => {
      ev.dataTransfer?.setData('text/typepad-path', e.path);
      if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
    });
    if (e.isDir) this.allowDrop(row, e.path);
    return row;
  }

  private allowDrop(el: HTMLElement, folder: string) {
    el.addEventListener('dragover', (ev) => {
      if (!ev.dataTransfer?.types.includes('text/typepad-path')) return;
      ev.preventDefault();
      ev.stopPropagation();
      el.classList.add('drop-target');
    });
    el.addEventListener('dragleave', () => el.classList.remove('drop-target'));
    el.addEventListener('drop', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      el.classList.remove('drop-target');
      const from = ev.dataTransfer?.getData('text/typepad-path');
      if (from && from !== folder && !folder.startsWith(from + '/') && dirname(from) !== folder) {
        this.actions.move(from, folder);
      }
    });
  }

  toggle(path: string, force?: boolean) {
    const open = force ?? !this.expanded.has(path);
    if (open) this.expanded.add(path);
    else this.expanded.delete(path);
    this.actions.toggleFolder(path, open);
    this.render();
  }

  expandedFolders() {
    return [...this.expanded];
  }

  private entryMenu(e: Entry, x: number, y: number) {
    const folder = e.isDir ? e.path : dirname(e.path);
    openMenu(x, y, [
      ...(e.isDir
        ? []
        : [
            { label: 'Open', run: () => this.actions.open(e.path) },
            { label: this.view.pinned.includes(e.path) ? 'Unpin' : 'Pin to top', run: () => this.actions.togglePin(e.path) },
          ]),
      { label: 'New note here', run: () => this.actions.newNote(folder) },
      { label: 'New folder here', run: () => this.actions.newFolder(folder) },
      'sep',
      { label: 'Rename…', run: () => this.actions.rename(e.path) },
      { label: 'Move to trash', danger: true, run: () => this.actions.trash(e.path) },
    ]);
  }

  private rootMenu(x: number, y: number) {
    openMenu(x, y, [
      { label: 'New note', run: () => this.actions.newNote('') },
      { label: 'New folder', run: () => this.actions.newFolder('') },
    ]);
  }

  // ---------- Search ----------

  private async runSearch() {
    const q = this.searchInput.value.trim();
    const seq = ++this.searchSeq;
    if (!q) return this.render();
    const hits = await this.actions.search(q);
    if (seq !== this.searchSeq) return; // a newer search started
    clear(this.treeEl);
    if (!hits.length) {
      this.treeEl.append(h('div', { class: 'tree-empty' }, `Nothing matches “${q}”.`));
      return;
    }
    for (const hit of hits) {
      const el = h(
        'div',
        { class: 'hit', role: 'option', tabindex: '-1', onclick: () => this.openHit(hit) },
        h('div', { class: 'hit-path' }, stripExt(hit.path)),
        hit.line ? h('div', { class: 'hit-snip' }, ...highlight(hit.snippet, q)) : null,
      );
      this.treeEl.append(el);
    }
  }

  private openHit(hit: SearchHit) {
    this.actions.open(hit.path, hit.line ? this.searchInput.value.trim() : undefined);
  }

  private onSearchKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      this.searchInput.value = '';
      this.render();
      (document.querySelector('.ProseMirror') as HTMLElement | null)?.focus();
    } else if (e.key === 'Enter') {
      (this.treeEl.querySelector('.hit') as HTMLElement | null)?.click();
    }
  }
}

function highlight(text: string, q: string): (string | Node)[] {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i === -1) return [text];
  return [text.slice(0, i), h('mark', {}, text.slice(i, i + q.length)), text.slice(i + q.length)];
}
