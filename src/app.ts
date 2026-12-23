import { Editor } from '@tiptap/core';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import type { Backend, Entry } from './backend';
import { basename, dirname, join, slugTitle, stripExt, uniqueName } from './backend/paths';
import { DictationController } from './dictation/controller';
import { buildExtensions } from './editor/extensions';
import { findMatches } from './editor/findReplace';
import { applySettings, normalizeSettings, type Settings } from './settings';
import { Toolbar, ZOOMS } from './ui/toolbar';
import { h, icon, isMod } from './ui/dom';
import { FindBar } from './ui/findbar';
import { askMissingFolder, closeOverlay, hasOverlay, openPalette, promptText, showInfo, toast, type PaletteItem } from './ui/overlays';
import { openSettings } from './ui/settingsPanel';
import { Home } from './ui/home';
import { SyncController, conflictCopyName, statusDetail, statusLabel, type SyncStatus } from './sync';
import type { SyncResult } from './backend';
import { SYNC_HELP, syncSection } from './ui/syncSettings';
import { SpellSupport } from './spell/spellSupport';
import { WELCOME } from './welcome';
import { IMAGES_DIR, Pictures, imagesPrefix, relinkPictures } from './images';
import { openHistory } from './ui/history';
import { dailyNoteHeading, dailyNotePath, dropPaths, remapPaths } from './notesView';

const SAVE_DELAY = 500;

interface OpenNote {
  path: string;
  saved: string; // markdown last written to / read from disk
}

type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

interface Command {
  id: string;
  label: string;
  keys?: string;
  group?: string;
  keywords?: string;
  run: () => void;
}

export class App {
  settings!: Settings;
  editor!: Editor;
  private home!: Home;
  private view: 'home' | 'editor' = 'home';
  private backBtn!: HTMLButtonElement;
  private findbar!: FindBar;
  private toolbar!: Toolbar;
  dictation!: DictationController;
  private titleInput!: HTMLInputElement;
  private fitTitle() {
    this.titleInput.size = Math.max(8, this.titleInput.value.length + 1);
  }
  private crumbs!: HTMLElement;
  private saveStateEl!: HTMLElement;
  private syncEl!: HTMLButtonElement;
  private homeSyncEl!: HTMLButtonElement;
  /** Path of a note made with New note and not yet left; cleared when you go home. */
  private freshNote = '';
  sync!: SyncController;
  private wordsEl!: HTMLElement;
  private mainEl!: HTMLElement;
  private tree: Entry[] = [];
  private current: OpenNote | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private settingsTimer: ReturnType<typeof setTimeout> | undefined;
  private settingsDirty = false;
  private saving: Promise<void> = Promise.resolve();
  private notesDir = '';
  private spell = new SpellSupport({ settings: () => this.settings, update: (p) => this.updateSettings(p), editor: () => this.editor });

  private pictures = new Pictures(
    {
      readImage: (p) => this.backend.readImage(p),
      writeImage: (p, d) => this.backend.writeImage(p, d),
      clipboardPictures: () => this.backend.clipboardPictures(),
    },
    () => this.current?.path ?? '',
    (src, err) => this.pictureFailed(src, err),
  );

  constructor(private backend: Backend, private root: HTMLElement) {}

  async start() {
    const raw = await this.backend.loadSettings().catch(() => ({}));
    this.settings = normalizeSettings(raw);
    applySettings(this.settings);
    this.notesDir = await this.backend.notesDir();
    // Used before, but the folder is gone: it was moved or renamed. Ask where
    // it is rather than creating an empty one that looks like lost notes.
    // The same goes for a folder that had notes and is now empty: something
    // (an older TypePad, a save) recreated it after the move.
    const usedBefore = Object.keys(raw).length > 0;
    const exists = await this.backend.notesDirExists().catch(() => true);
    const emptied = exists && this.settings.notesSeen === this.notesDir && !countNotes(await this.backend.listTree());
    if ((usedBefore && !exists) || emptied) {
      if ((await askMissingFolder(this.notesDir, emptied)) === 'pick' && (await this.pickNotesFolder())) return;
    }
    if (!exists) await this.backend.createNotesDir();
    this.buildDom();
    this.bindKeys();
    void this.spell.load().catch((e) => console.error('spellcheck dictionary failed to load', e));
    await this.refreshTree();
    if (!this.allNotes().length && this.backend.kind === 'tauri') {
      await this.backend.writeNote('Welcome.md', WELCOME);
      await this.refreshTree();
    }
    if (this.allNotes().length && this.settings.notesSeen !== this.notesDir) this.updateSettings({ notesSeen: this.notesDir });
    // Like Docs: start on the files screen, in the folder you were last in.
    this.showHome(this.settings.lastFolder);
    addEventListener('focus', () => this.onWindowFocus());
    this.sync = new SyncController(this.backend, {
      beforeSync: () => this.flush(),
      afterSync: (r) => this.afterSync(r),
      onStatus: (st) => this.showSyncStatus(st),
    });
    await this.sync.init(this.settings.syncInterval);
    if (this.backend.kind === 'tauri') void this.syncOnClose();
    addEventListener('beforeunload', () => void this.flush());
    document.addEventListener('visibilitychange', () => document.hidden && void this.flush());
  }

  // ---------- DOM ----------

  private buildDom() {
    this.home = new Home({
      open: (p, q) => void this.open(p, q),
      newNote: (f) => void this.newNote(f),
      newFolder: (f) => void this.newFolder(f),
      rename: (p) => void this.renameEntry(p),
      trash: (p) => void this.trashEntry(p),
      move: (p, f) => void this.move(p, f),
      togglePin: (p) => this.togglePin(p),
      search: async (q) => {
        await this.flush();
        return this.backend.search(q);
      },
      previews: (paths) => this.backend.previews(paths),
      folderChanged: (f) => f !== this.settings.lastFolder && this.updateSettings({ lastFolder: f }),
      setLayout: (homeLayout) => this.updateSettings({ homeLayout }),
      openSettings: () => this.openSettings(),
    });
    this.syncHomeView();
    this.homeSyncEl = h('button', { class: 'sync-state off', 'aria-label': 'Sync status', onclick: () => void this.syncNow() });
    this.home.statusSlot.append(this.homeSyncEl);

    this.titleInput = h('input', {
      class: 'title-input',
      type: 'text',
      placeholder: 'Untitled',
      spellcheck: 'false',
      'aria-label': 'Note title',
    });
    this.titleInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        this.focusEditorStart();
      } else if (e.key === 'Escape') {
        this.titleInput.value = this.current ? stripExt(basename(this.current.path)) : '';
        this.fitTitle();
        this.focusEditorStart();
      }
    });
    this.titleInput.addEventListener('blur', () => void this.commitTitle());

    const editorEl = h('div', { class: 'editor' });
    this.crumbs = h('div', { class: 'crumbs' });
    this.saveStateEl = h('span', { class: 'save-state' });
    this.wordsEl = h('button', { title: 'Word count (Ctrl+Shift+C)', onclick: () => this.showWordCount() });
    this.findbar = new FindBar(() => this.editor);
    this.toolbar = new Toolbar({
      editor: () => this.editor,
      baseSize: () => this.settings.fontSize,
      zoom: () => this.settings.zoom,
      setZoom: (zoom) => this.updateSettings({ zoom }),
      run: (id) => this.commands().find((c) => c.id === id)?.run(),
    });
    this.dictation = new DictationController(this.backend.dictation, () => this.editor);

    const scroller = h('div', { class: 'scroller' }, h('div', { class: 'page' }, editorEl));
    // The title sits top-left like a Google Doc's name; it grows with its text.
    this.titleInput.addEventListener('input', () => this.fitTitle());
    scroller.addEventListener('mousedown', (e) => {
      // Clicking the empty area below the text focuses the end of the note.
      if (e.target === scroller || (e.target as HTMLElement).classList.contains('page')) {
        e.preventDefault();
        this.editor.commands.focus('end');
      }
    });

    this.mainEl = h(
      'main',
      { class: 'main' },
      h(
        'div',
        { class: 'topbar' },
        (this.backBtn = h(
          'button',
          { class: 'back-btn', title: 'Back to your files (Alt+Left)', onclick: () => void this.goHome() },
          icon('back', 18),
          h('span', { class: 'back-label' }, 'Notes'),
        )),
        h('span', { class: 'title-sep', 'aria-hidden': 'true' }, '/'),
        this.titleInput,
        this.crumbs,
        (this.syncEl = h('button', { class: 'sync-state off', 'aria-label': 'Sync status', onclick: () => void this.syncNow() })),
        this.saveStateEl,
      ),
      h('div', { class: 'toolbar-wrap' }, this.toolbar.el),
      this.findbar.el,
      scroller,
      h('footer', { class: 'statusbar' }, this.dictation.el, this.wordsEl),
    );
    this.mainEl.hidden = true;
    this.root.append(this.home.el, this.mainEl);

    this.editor = new Editor({
      element: editorEl,
      extensions: buildExtensions({
        smartPunctuation: () => this.settings.smartTyping,
        autocorrect: () => this.settings.autocorrect,
        spellcheck: this.spell.options(),
        pictures: this.pictures,
      }),
      contentType: 'markdown',
      content: '',
      // TypePad draws its own underlines; the webview's native spellcheck stays off.
      editorProps: { attributes: { spellcheck: 'false', 'aria-label': 'Note' } },
      onUpdate: () => (this.spell.syncCard(), this.toolbar.refresh(), this.onEdit()),
      onSelectionUpdate: () => (this.spell.syncCard(), this.toolbar.refresh()),
      onBlur: () => void this.flush(),
    });
  }

  /** Focus synchronously: TipTap's focus() defers a frame, which loses fast keystrokes. */
  private focusEditorStart() {
    this.editor.view.focus();
    this.editor.commands.setTextSelection(1);
  }

  // ---------- Notes ----------

  private allNotes(entries = this.tree): Entry[] {
    return entries.flatMap((e) => (e.isDir ? this.allNotes(e.children ?? []) : [e]));
  }

  private siblings(folder: string): Set<string> {
    let list = this.tree;
    if (folder) {
      for (const part of folder.split('/')) list = list.find((e) => e.isDir && e.name === part)?.children ?? [];
    }
    return new Set(list.map((e) => e.name.toLowerCase()));
  }

  async refreshTree() {
    this.tree = await this.backend.listTree();
    this.home.setTree(this.tree);
  }

  async open(path: string, focusText?: string) {
    await this.flush();
    let text: string;
    try {
      text = await this.backend.readNote(path);
    } catch (err) {
      toast(`Couldn't open ${stripExt(basename(path))}: ${err}`);
      await this.refreshTree();
      return;
    }
    this.showEditorView();
    this.editor.setEditable(true);
    this.loadIntoEditor(text);
    this.current = { path, saved: this.editor.getMarkdown() };
    this.titleInput.value = stripExt(basename(path));
    this.fitTitle();
    this.updateBackLabel();
    this.setSaveState('saved');
    this.updateWords();
    this.findbar.refresh();
    if (this.settings.lastOpened !== path) this.updateSettings({ lastOpened: path });

    if (focusText) {
      const m = findMatches(this.editor.state.doc, focusText)[0];
      if (m) {
        this.editor.view.dispatch(this.editor.state.tr.setSelection(TextSelection.create(this.editor.state.doc, m.from, m.to)).scrollIntoView());
      }
      this.editor.commands.focus();
    } else if (!text.trim()) {
      this.titleInput.focus();
      this.titleInput.select();
    } else {
      this.focusEditorStart();
    }
  }

  /** Replace the document without polluting undo history with the previous note. */
  private loadIntoEditor(markdown: string) {
    this.editor.commands.setContent(markdown, { contentType: 'markdown', emitUpdate: false });
    const state = EditorState.create({ doc: this.editor.state.doc, plugins: this.editor.state.plugins });
    this.editor.view.updateState(state);
    (this.editor.view.dom.parentElement?.closest('.scroller') as HTMLElement | null)?.scrollTo(0, 0);
  }

  // ---------- Views ----------

  /** The files screen. `focusPath` re-selects a tile (e.g. the note you just left). */
  showHome(folder = this.home.currentFolder, focusPath = '') {
    this.view = 'home';
    this.findbar.isOpen && this.findbar.close();
    this.mainEl.hidden = true;
    this.home.el.hidden = false;
    document.title = 'TypePad';
    this.home.setFolder(folder, focusPath);
    if (!focusPath) setTimeout(() => this.home.focus());
  }

  /** Save, then leave the note for the files screen (in the note's folder). */
  async goHome() {
    this.spell.hideCard();
    let note = this.current;
    await this.flush();
    // A new note left blank shouldn't litter the files screen with "Untitled".
    if (note && note.path === this.freshNote && !this.editor.state.doc.textContent.trim()) {
      const blank = note.path;
      if (await this.backend.readNote(blank).then((t) => !t.trim(), () => false)) {
        await this.backend.trash(blank).catch(() => undefined);
        note = null;
      }
    }
    this.freshNote = '';
    await this.refreshTree();
    this.current = null;
    this.showHome(note ? dirname(note.path) : this.home.currentFolder, note?.path ?? '');
  }

  private showEditorView() {
    this.view = 'editor';
    this.home.el.hidden = true;
    this.mainEl.hidden = false;
  }

  private updateBackLabel() {
    if (!this.current) return;
    const folder = dirname(this.current.path);
    (this.backBtn.querySelector('.back-label') as HTMLElement).textContent = folder ? basename(folder) : 'Notes';
    this.crumbs.textContent = '';
    document.title = `${stripExt(basename(this.current.path))} - TypePad`;
  }

  private onEdit() {
    if (!this.current) return;
    this.setSaveState('dirty');
    this.updateWords();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), SAVE_DELAY);
  }

  /** Save the open note now if it has unsaved changes. Safe to call often. */
  flush(): Promise<void> {
    clearTimeout(this.saveTimer);
    this.flushSettings();
    this.saving = this.saving.then(async () => {
      await this.pictures.settled();
      const note = this.current;
      if (!note) return;
      const md = this.editor.getMarkdown();
      if (md === note.saved) {
        if (this.current === note) this.setSaveState('saved');
        return;
      }
      this.setSaveState('saving');
      try {
        await this.backend.writeNote(note.path, md);
        note.saved = md;
        if (this.current === note) this.setSaveState(this.editor.getMarkdown() === md ? 'saved' : 'dirty');
      } catch (err) {
        this.setSaveState('error', String(err));
      }
    });
    return this.saving;
  }

  /** A pasted picture didn't reach the disk: say so, and don't leave a dead link. */
  private pictureFailed(src: string, err: unknown) {
    const { tr, doc } = this.editor.state;
    doc.descendants((node, pos) => {
      if (node.type.name === 'image' && node.attrs.src === src) tr.delete(tr.mapping.map(pos), tr.mapping.map(pos + 1));
    });
    if (tr.docChanged) this.editor.view.dispatch(tr);
    toast(`Couldn't save the picture: ${err}`, undefined, 8000);
  }

  private setSaveState(state: SaveState, detail = '') {
    const text = { saved: 'Saved', dirty: 'Edited', saving: 'Saving…', error: 'Not saved!' }[state];
    this.saveStateEl.textContent = text;
    this.saveStateEl.className = `save-state ${state}`;
    this.saveStateEl.title = detail || (state === 'saved' ? 'All changes saved to disk' : '');
  }

  private updateWords() {
    const words = this.current ? this.editor.storage.characterCount.words() : 0;
    this.wordsEl.textContent = `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`;
  }

  private askingForFolder = false;

  private async onWindowFocus() {
    // Moved away in the file manager while TypePad was open: ask, and never
    // save into (or sync) a recreated empty folder.
    if (!(await this.backend.notesDirExists().catch(() => true))) {
      if (this.askingForFolder) return;
      this.askingForFolder = true;
      await this.flush().catch(() => {});
      const choice = await askMissingFolder(this.notesDir);
      this.askingForFolder = false;
      if (choice === 'pick' && (await this.pickNotesFolder())) return;
      await this.backend.createNotesDir();
    }
    void this.sync?.run('focus');
    // Pick up changes made outside TypePad (sync, another editor).
    await this.refreshTree();
    const note = this.current;
    if (!note) return;
    if (!this.allNotes().some((n) => n.path === note.path)) return;
    const onDisk = await this.backend.readNote(note.path).catch(() => null);
    if (onDisk === null || this.current !== note) return;
    const dirty = this.editor.getMarkdown() !== note.saved;
    if (!dirty && onDisk !== note.saved) {
      const { from } = this.editor.state.selection;
      this.loadIntoEditor(onDisk);
      note.saved = this.editor.getMarkdown();
      const pos = Math.min(from, this.editor.state.doc.content.size - 1);
      this.editor.commands.setTextSelection(Math.max(1, pos));
      this.updateWords();
      toast('Reloaded: this note changed on disk');
    }
  }

  async newNote(folder = this.defaultFolder()) {
    await this.flush();
    const name = uniqueName('Untitled', '.md', this.siblings(folder));
    const path = join(folder, name);
    await this.backend.writeNote(path, '');
    await this.refreshTree();
    await this.open(path);
    this.freshNote = path;
    this.titleInput.focus();
    this.titleInput.select();
  }

  /** Where new things go: the open note's folder, or the folder on screen. */
  private defaultFolder() {
    return this.view === 'editor' && this.current ? dirname(this.current.path) : this.home.currentFolder;
  }

  async newFolder(parent = this.defaultFolder()) {
    const name = await promptText(parent ? `New folder in ${parent}` : 'New folder', '', { placeholder: 'Folder name', okLabel: 'Create' });
    if (!name) return;
    const safe = slugTitle(name);
    if (!parent && safe.toLowerCase() === IMAGES_DIR) return toast(`“${safe}” is where TypePad keeps your pictures. Pick another name`);
    if (this.siblings(parent).has(safe.toLowerCase())) return toast(`“${safe}” already exists`);
    const path = join(parent, safe);
    await this.backend.createFolder(path);
    await this.refreshTree();
    if (this.view === 'home') this.showHome(parent, path);
    toast(`Created folder “${safe}”`, undefined, 1500);
  }

  /** Rename the open note from the title field. */
  private async commitTitle() {
    const note = this.current;
    if (!note) return;
    const oldName = basename(note.path);
    const ext = oldName.match(/\.[^.]+$/)?.[0] ?? '.md';
    const wanted = slugTitle(this.titleInput.value);
    if (wanted === stripExt(oldName)) return;
    const folder = dirname(note.path);
    const taken = this.siblings(folder);
    taken.delete(oldName.toLowerCase());
    const newName = uniqueName(wanted, ext, taken);
    await this.renamePath(note.path, join(folder, newName));
  }

  async renameEntry(path: string) {
    const entryName = basename(path);
    const isNote = /\.(md|markdown|txt)$/i.test(entryName);
    const ext = isNote ? entryName.match(/\.[^.]+$/)![0] : '';
    const name = await promptText('Rename', isNote ? stripExt(entryName) : entryName, { okLabel: 'Rename' });
    if (!name) return;
    const target = join(dirname(path), slugTitle(name) + ext);
    if (target !== path && this.siblings(dirname(path)).has(basename(target).toLowerCase()) && target.toLowerCase() !== path.toLowerCase()) {
      return toast(`“${basename(target)}” already exists`);
    }
    await this.renamePath(path, target);
  }

  private async renamePath(from: string, to: string) {
    if (from === to) return;
    await this.flush();
    try {
      await this.backend.rename(from, to);
    } catch (err) {
      toast(String(err));
      if (this.current) this.titleInput.value = stripExt(basename(this.current.path));
      this.fitTitle();
      return;
    }
    await this.relinkMoved(from, to);
    if (this.settings.pinned.some((p) => p === from || p.startsWith(from + '/'))) {
      this.updateSettings({ pinned: remapPaths(this.settings.pinned, from, to) });
    }
    if (this.current && (this.current.path === from || this.current.path.startsWith(from + '/'))) {
      this.current.path = to + this.current.path.slice(from.length);
      this.titleInput.value = stripExt(basename(this.current.path));
      this.fitTitle();
      this.updateBackLabel();
      this.updateSettings({ lastOpened: this.current.path });
    }
    await this.refreshTree();
  }

  /** Notes link to pictures relative to their own folder; keep that true after a move. */
  private async relinkMoved(from: string, to: string) {
    if (imagesPrefix(from) === imagesPrefix(to)) return;
    for (const { path } of this.allNotes()) {
      if (path !== from && !path.startsWith(from + '/')) continue;
      const moved = to + path.slice(from.length);
      try {
        const md = await this.backend.readNote(moved);
        const fixed = relinkPictures(md, path, moved);
        if (fixed !== md) await this.backend.writeNote(moved, fixed);
      } catch (err) {
        console.error('could not update picture links in', moved, err); // still shown: load() falls back to images/
      }
    }
  }

  async move(from: string, folder: string) {
    const target = join(folder, basename(from));
    if (this.siblings(folder).has(basename(from).toLowerCase())) return toast(`“${basename(from)}” already exists there`);
    await this.renamePath(from, target);
    toast(`Moved “${stripExt(basename(from))}” to ${folder ? `“${basename(folder)}”` : 'Notes'}`, undefined, 2000);
  }

  async trashEntry(path: string) {
    await this.flush();
    const inTrash = await this.backend.trash(path);
    if (this.settings.pinned.some((p) => p === path || p.startsWith(path + '/'))) {
      this.updateSettings({ pinned: dropPaths(this.settings.pinned, path) });
    }
    const affected = this.current && (this.current.path === path || this.current.path.startsWith(path + '/'));
    await this.refreshTree();
    if (affected) {
      this.current = null;
      this.showHome(dirname(path));
    }
    toast(`Moved “${stripExt(basename(path))}” to trash`, {
      label: 'Undo',
      run: async () => {
        await this.backend.rename(inTrash, path);
        await this.refreshTree();
        if (this.view === 'home') this.showHome(this.home.currentFolder, path);
      },
    }, 8000);
  }

  // ---------- Files screen personalization ----------

  private syncHomeView() {
    this.home.setView({
      pinned: this.settings.pinned,
      sortBy: this.settings.homeSort,
      layout: this.settings.homeLayout,
    });
  }

  togglePin(path: string) {
    const pinned = this.settings.pinned.includes(path)
      ? this.settings.pinned.filter((p) => p !== path)
      : [...this.settings.pinned, path];
    this.updateSettings({ pinned });
    toast(pinned.includes(path) ? 'Pinned to the top of its folder' : 'Unpinned', undefined, 1500);
  }

  /** Open today's note in `Daily/`, creating it with a date heading the first time. */
  async openDailyNote() {
    const path = dailyNotePath();
    if (!this.allNotes().some((n) => n.path === path)) {
      await this.flush();
      await this.backend.writeNote(path, `# ${dailyNoteHeading()}\n\n`);
      await this.refreshTree();
    }
    await this.open(path);
    this.editor.commands.focus('end');
  }

  // ---------- Formatting helpers ----------

  async editLink() {
    const ed = this.editor;
    const existing = ed.getAttributes('link').href as string | undefined;
    const { empty } = ed.state.selection;
    const url = await promptText(existing ? 'Edit link' : 'Insert link', existing ?? '', { placeholder: 'https://…', okLabel: 'Apply' });
    if (url === null) return ed.commands.focus();
    if (!url) return ed.chain().focus().extendMarkRange('link').unsetLink().run();
    const href = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
    if (empty && !existing) {
      ed.chain().focus().insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href } }] }).run();
    } else {
      ed.chain().focus().extendMarkRange('link').setLink({ href }).run();
    }
  }

  async print() {
    await this.flush();
    document.title = this.current ? stripExt(basename(this.current.path)) : 'TypePad';
    try {
      await this.backend.print();
    } catch (err) {
      toast(`Couldn't print: ${err}`);
    }
  }

  showWordCount() {
    const cc = this.editor.storage.characterCount;
    const { from, to, empty } = this.editor.state.selection;
    const text = this.editor.state.doc.textBetween(0, this.editor.state.doc.content.size, '\n', ' ');
    const words = cc.words();
    const rows: [string, string][] = [
      ['Words', words.toLocaleString()],
      ['Characters', cc.characters().toLocaleString()],
      ['Characters excluding spaces', text.replace(/\s/g, '').length.toLocaleString()],
      ['Reading time', `${Math.max(1, Math.round(words / 230))} min`],
    ];
    if (!empty) {
      const sel = this.editor.state.doc.textBetween(from, to, ' ', ' ');
      rows.unshift(['Selected words', String(sel.split(/\s+/).filter(Boolean).length)]);
    }
    showInfo('Word count', h('div', { class: 'stats' }, ...rows.flatMap(([k, v]) => [h('span', {}, k), h('span', {}, v)])));
  }

  // ---------- Sync ----------

  async syncNow() {
    if (!this.sync.enabled) return this.openSettings();
    const r = await this.sync.run('manual');
    if (r) toast(this.sync.status.message || 'Synced', undefined, 1500);
    else if (this.sync.status.phase !== 'idle') toast(this.sync.status.message);
  }

  private showSyncStatus(st: SyncStatus) {
    for (const el of [this.syncEl, this.homeSyncEl]) {
      el.textContent = statusLabel(st, this.sync?.info ?? null);
      el.className = `sync-state ${st.phase}`;
      el.title = statusDetail(st, this.sync?.info ?? null);
    }
  }

  /** Reload what the other device changed. Never drops text typed during the sync. */
  private async afterSync(r: SyncResult) {
    if (r.conflicts.length) {
      toast(`Kept both versions: ${r.conflicts.map((c) => `“${stripExt(basename(c))}”`).join(', ')} has the other device's text`, undefined, 8000);
    }
    if (!r.changed.length && !r.conflicts.length) return;
    await this.refreshTree();
    const note = this.current;
    if (!note || !r.changed.includes(note.path)) return;
    if (!this.allNotes().some((n) => n.path === note.path)) return; // moved away remotely; a save recreates it if edited
    const onDisk = await this.backend.readNote(note.path).catch(() => null);
    if (onDisk === null || this.current !== note) return;
    const mine = this.editor.getMarkdown();
    if (mine === note.saved) {
      const { from } = this.editor.state.selection;
      this.loadIntoEditor(onDisk);
      note.saved = this.editor.getMarkdown();
      this.editor.commands.setTextSelection(Math.max(1, Math.min(from, this.editor.state.doc.content.size - 1)));
      this.updateWords();
      return;
    }
    // Typed while syncing: keep typing here, park the other device's text beside it.
    const copy = conflictCopyName(note.path, new Date(), this.siblings(dirname(note.path)));
    await this.backend.writeNote(copy, onDisk);
    note.saved = onDisk;
    await this.refreshTree();
    void this.flush();
    toast(`Kept both versions: the other device's text is in “${stripExt(basename(copy))}”`, undefined, 8000);
  }

  /** Close = save + one last sync (capped so closing never hangs). */
  private async syncOnClose() {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().onCloseRequested(async () => {
      await this.flush();
      if (!this.sync.enabled) return;
      toast('Syncing before closing…');
      await Promise.race([this.sync.run('quit'), new Promise((r) => setTimeout(r, 10_000))]);
    });
  }

  async showHistory() {
    const note = this.current;
    if (!note) return;
    await this.flush();
    let versions: Awaited<ReturnType<Backend['noteHistory']>> = [];
    try {
      versions = await this.backend.noteHistory(note.path);
    } catch (err) {
      return toast(`Couldn't read history: ${err}`);
    }
    openHistory({
      title: stripExt(basename(note.path)),
      current: this.editor.getMarkdown(),
      versions,
      load: (v) => this.backend.noteVersion(v),
      setUpSync: () => this.openSettings(),
      restore: (text) => {
        if (this.current !== note) return;
        // A normal edit: undoable with Ctrl+Z, and autosaved like typing.
        this.editor.chain().focus().setContent(text, { contentType: 'markdown' }).run();
        toast('Restored. Press Ctrl+Z to undo', undefined, 5000);
      },
    });
  }

  showSyncHelp() {
    showInfo('Sync', h('div', { class: 'stats sync-help' }, ...SYNC_HELP.flatMap(([k, v]) => [h('span', {}, k), h('span', {}, v)])));
  }

  // ---------- Settings ----------

  updateSettings(patch: Partial<Settings>) {
    this.settings = { ...this.settings, ...patch };
    applySettings(this.settings);
    if ('pinned' in patch || 'homeSort' in patch || 'homeLayout' in patch) this.syncHomeView();
    if ('spellcheck' in patch) this.spell.refresh();
    clearTimeout(this.settingsTimer);
    this.settingsDirty = true;
    this.settingsTimer = setTimeout(() => this.flushSettings(), 300);
  }

  /** Write settings now if a change is still waiting on the debounce (e.g. when closing). */
  private flushSettings() {
    clearTimeout(this.settingsTimer);
    if (!this.settingsDirty) return;
    this.settingsDirty = false;
    void this.backend.saveSettings(this.settings as unknown as Record<string, unknown>);
  }

  openSettings() {
    openSettings({
      settings: this.settings,
      notesDir: this.notesDir,
      canPickFolder: this.backend.kind === 'tauri',
      update: (p) => this.updateSettings(p),
      extra: [
        syncSection({
          sync: this.sync,
          interval: this.settings.syncInterval,
          setInterval: (syncInterval) => {
            this.updateSettings({ syncInterval });
            this.sync.setInterval(syncInterval);
          },
          syncNow: async () => void (await this.sync.run('manual')),
          showHelp: () => this.showSyncHelp(),
        }),
      ],
      pickFolder: async () => void (await this.pickNotesFolder()),
    });
  }


  /** Choose the notes folder, then reload. False if cancelled. */
  async pickNotesFolder(): Promise<boolean> {
    let picked: unknown = null;
    if (this.backend.kind === 'tauri') {
      const { open } = await import('@tauri-apps/plugin-dialog');
      picked = await open({ directory: true, title: 'Choose your notes folder', defaultPath: this.notesDir });
    }
    if (typeof picked !== 'string') return false;
    await this.flush();
    clearTimeout(this.settingsTimer);
    this.settings = { ...this.settings, notesDir: picked, lastOpened: '', lastFolder: '' };
    await this.backend.saveSettings(this.settings as unknown as Record<string, unknown>);
    location.reload();
    return true;
  }

  /** Ctrl+= / Ctrl+- step through the toolbar's zoom levels; Ctrl+0 resets. */
  private zoom(delta: number) {
    const cur = this.settings.zoom;
    const zoom =
      delta === 0 ? 100 : delta > 0 ? (ZOOMS.find((z) => z > cur) ?? cur) : ([...ZOOMS].reverse().find((z) => z < cur) ?? cur);
    this.updateSettings({ zoom });
    this.toolbar.refresh();
    toast(`Zoom ${zoom}%`, undefined, 1200);
  }

  /** Docs: Ctrl+Shift+. / Ctrl+Shift+, grow or shrink the selected text. */
  private stepFontSize(delta: number) {
    const cur = parseInt((this.editor.getAttributes('textStyle').fontSize as string) || '', 10) || this.settings.fontSize;
    const n = Math.max(6, Math.min(96, cur + delta));
    const c = this.editor.chain().focus();
    (n === this.settings.fontSize ? c.unsetFontSize() : c.setFontSize(`${n}px`)).run();
  }

  // ---------- Commands & keys ----------

  commands(): Command[] {
    const ed = () => this.editor.chain().focus();
    return [
      { id: 'new-note', label: 'New note', keys: 'Ctrl+N', group: 'File', run: () => void this.newNote() },
      { id: 'new-folder', label: 'New folder', group: 'File', run: () => void this.newFolder() },
      { id: 'open', label: 'Open note…', keys: 'Ctrl+O', group: 'File', keywords: 'switch go to file', run: () => this.openQuickSwitcher() },
      { id: 'daily', label: "Today's note", group: 'File', keywords: 'daily journal date diary', run: () => void this.openDailyNote() },
      {
        id: 'pin',
        label: this.current && this.settings.pinned.includes(this.current.path) ? 'Unpin note' : 'Pin note to top of its folder',
        group: 'File',
        keywords: 'favorite star',
        run: () => this.current && this.togglePin(this.current.path),
      },
      {
        id: 'sort',
        label: this.settings.homeSort === 'name' ? 'Sort files by last edited' : 'Sort files by name',
        group: 'View',
        keywords: 'order notes folders recent',
        run: () => this.updateSettings({ homeSort: this.settings.homeSort === 'name' ? 'modified' : 'name' }),
      },
      { id: 'rename', label: 'Rename note', group: 'File', run: () => this.current && void this.renameEntry(this.current.path) },
      { id: 'trash', label: 'Move note to trash', group: 'File', keywords: 'delete remove', run: () => this.current && void this.trashEntry(this.current.path) },
      { id: 'print', label: 'Print or save as PDF', keys: 'Ctrl+P', group: 'File', keywords: 'export pdf download', run: () => void this.print() },
      { id: 'search', label: 'Search all notes', keys: 'Ctrl+Shift+S', group: 'File', run: () => this.focusSearch() },
      { id: 'find', label: 'Find in note', keys: 'Ctrl+F', group: 'Edit', run: () => this.findbar.open(false) },
      { id: 'replace', label: 'Find and replace', keys: 'Ctrl+H', group: 'Edit', run: () => this.findbar.open(true) },
      { id: 'undo', label: 'Undo', keys: 'Ctrl+Z', group: 'Edit', run: () => ed().undo().run() },
      { id: 'redo', label: 'Redo', keys: 'Ctrl+Y', group: 'Edit', run: () => ed().redo().run() },
      { id: 'bold', label: 'Bold', keys: 'Ctrl+B', group: 'Format', run: () => ed().toggleBold().run() },
      { id: 'italic', label: 'Italic', keys: 'Ctrl+I', group: 'Format', run: () => ed().toggleItalic().run() },
      { id: 'underline', label: 'Underline', keys: 'Ctrl+U', group: 'Format', run: () => ed().toggleUnderline().run() },
      { id: 'strike', label: 'Strikethrough', keys: 'Alt+Shift+5', group: 'Format', run: () => ed().toggleStrike().run() },
      { id: 'code', label: 'Inline code', group: 'Format', run: () => ed().toggleCode().run() },
      { id: 'link', label: 'Insert link', keys: 'Ctrl+K', group: 'Format', run: () => void this.editLink() },
      { id: 'clear', label: 'Clear formatting', keys: 'Ctrl+\\', group: 'Format', run: () => ed().unsetAllMarks().clearNodes().run() },
      { id: 'p', label: 'Normal text', keys: 'Ctrl+Alt+0', group: 'Format', run: () => ed().setParagraph().run() },
      ...[1, 2, 3].map((level) => ({
        id: `h${level}`,
        label: `Heading ${level}`,
        keys: `Ctrl+Alt+${level}`,
        group: 'Format',
        run: () => ed().toggleHeading({ level: level as 1 | 2 | 3 }).run(),
      })),
      { id: 'bullets', label: 'Bulleted list', keys: 'Ctrl+Shift+8', group: 'Format', run: () => ed().toggleBulletList().run() },
      { id: 'numbers', label: 'Numbered list', keys: 'Ctrl+Shift+7', group: 'Format', run: () => ed().toggleOrderedList().run() },
      { id: 'checklist', label: 'Checklist', keys: 'Ctrl+Shift+9', group: 'Format', keywords: 'todo task checkbox', run: () => ed().toggleTaskList().run() },
      { id: 'quote', label: 'Quote', keys: 'Ctrl+Shift+B', group: 'Format', keywords: 'blockquote', run: () => ed().toggleBlockquote().run() },
      { id: 'codeblock', label: 'Code block', keys: 'Ctrl+Alt+C', group: 'Format', run: () => ed().toggleCodeBlock().run() },
      { id: 'hr', label: 'Horizontal line', group: 'Insert', keywords: 'divider rule', run: () => ed().setHorizontalRule().run() },
      { id: 'dictate', label: 'Dictate (speech to text)', keys: 'Ctrl+Shift+D', group: 'Tools', keywords: 'voice typing microphone talk speak', run: () => void this.dictation.toggle() },
      { id: 'words', label: 'Word count', keys: 'Ctrl+Shift+C', group: 'Tools', run: () => this.showWordCount() },
      { id: 'home', label: 'Go to files', keys: 'Alt+Left', group: 'File', keywords: 'home folders browse back close note', run: () => void this.goHome() },
      {
        id: 'layout',
        label: this.settings.homeLayout === 'grid' ? 'Show files as a list' : 'Show files as a grid',
        group: 'View',
        keywords: 'icons tiles view',
        run: () => this.updateSettings({ homeLayout: this.settings.homeLayout === 'grid' ? 'list' : 'grid' }),
      },
      { id: 'zoom-in', label: 'Bigger text', keys: 'Ctrl+=', group: 'View', run: () => this.zoom(1) },
      { id: 'zoom-out', label: 'Smaller text', keys: 'Ctrl+-', group: 'View', run: () => this.zoom(-1) },
      { id: 'zoom-reset', label: 'Reset text size', keys: 'Ctrl+0', group: 'View', run: () => this.zoom(0) },
      { id: 'spell', label: 'Toggle spellcheck', group: 'Tools', run: () => this.updateSettings({ spellcheck: !this.settings.spellcheck }) },
      { id: 'sync', label: 'Sync now', keys: 'Ctrl+Alt+S', group: 'File', keywords: 'git push pull devices', run: () => void this.syncNow() },
      { id: 'history', label: 'Version history', keys: 'Ctrl+Alt+Shift+H', group: 'File', keywords: 'restore older previous revisions undo', run: () => void this.showHistory() },
      { id: 'sync-help', label: 'Sync help', group: 'App', keywords: 'syncthing git devices', run: () => this.showSyncHelp() },
      { id: 'autocorrect', label: 'Toggle autocorrect', group: 'Tools', keywords: 'typos', run: () => this.updateSettings({ autocorrect: !this.settings.autocorrect }) },
      { id: 'settings', label: 'Settings', keys: 'Ctrl+,', group: 'App', keywords: 'preferences font', run: () => this.openSettings() },
      { id: 'shortcuts', label: 'Keyboard shortcuts', keys: 'Ctrl+/', group: 'App', keywords: 'help keys', run: () => this.showShortcuts() },
    ];
  }

  openCommandPalette() {
    const items: PaletteItem[] = this.commands().map((c) => ({ label: c.label, hint: c.keys, group: c.group, keywords: c.keywords, run: c.run }));
    openPalette(items, 'Type a command…');
  }

  openQuickSwitcher() {
    const notes = [...this.allNotes()].sort((a, b) => b.modified - a.modified);
    openPalette(
      notes.map((n) => ({ label: stripExt(n.name), hint: dirname(n.path), keywords: n.path, run: () => void this.open(n.path) })),
      'Open a note…',
    );
  }

  showShortcuts() {
    const rows = this.commands().filter((c) => c.keys);
    rows.push(
      { id: 'x1', label: 'Command palette', keys: 'Ctrl+Shift+P or Alt+/', run: () => {} },
      { id: 'x2', label: 'Indent / outdent list', keys: 'Tab / Shift+Tab', run: () => {} },
    );
    showInfo('Keyboard shortcuts', h('div', { class: 'stats' }, ...rows.flatMap((c) => [h('span', {}, c.label), h('span', {}, h('kbd', {}, c.keys!))])));
  }

  private async focusSearch() {
    if (this.view === 'editor') await this.goHome();
    this.home.focusSearch();
  }

  private bindKeys() {
    addEventListener(
      'keydown',
      (e) => {
        const key = e.key.toLowerCase();
        const mod = isMod(e);
        let run: (() => void) | null = null;
        if (mod && e.shiftKey && key === 'p') run = () => this.openCommandPalette();
        else if (e.altKey && !mod && key === '/') run = () => this.openCommandPalette();
        else if (hasOverlay()) return; // let dialogs handle their own keys
        else if (e.altKey && !mod && !e.shiftKey && (key === 'arrowleft' || key === 'home') && this.view === 'editor') run = () => void this.goHome();
        else if (mod && e.shiftKey && !e.altKey && key === 'n') run = () => void this.newFolder();
        else if (this.view === 'home' && !mod && !e.altKey && e.key.length === 1 && /[\p{L}\p{N}]/u.test(e.key) && !(e.target instanceof HTMLInputElement)) {
          // Typing on the files screen starts a search, like a file manager.
          this.home.focusSearch();
          return;
        } else if (mod && !e.shiftKey && !e.altKey) {
          run = (
            {
              n: () => void this.newNote(),
              o: () => this.openQuickSwitcher(),
              p: () => void this.print(),
              s: () => void this.flush().then(() => toast('Saved', undefined, 1000)),
              f: () => this.findbar.open(false),
              h: () => this.findbar.open(true),
              k: () => void this.editLink(),
              ',': () => this.openSettings(),
              '/': () => this.showShortcuts(),
              '=': () => this.zoom(1),
              '+': () => this.zoom(1),
              '-': () => this.zoom(-1),
              '0': () => this.zoom(0),
            } as Record<string, () => void>
          )[key] ?? null;
        } else if (mod && e.shiftKey && e.altKey && key === 'h') {
          run = () => void this.showHistory(); // Docs: Ctrl+Alt+Shift+H version history
        } else if (mod && e.shiftKey && !e.altKey) {
          run = (
            {
              s: () => this.focusSearch(),
              c: () => this.showWordCount(),
              d: () => void this.dictation.toggle(),
              b: () => this.editor.chain().focus().toggleBlockquote().run(),
              '+': () => this.zoom(1),
              '>': () => this.stepFontSize(1),
              '.': () => this.stepFontSize(1),
              '<': () => this.stepFontSize(-1),
              ',': () => this.stepFontSize(-1),
            } as Record<string, () => void>
          )[key] ?? null;
        } else if (key === 'escape' && this.dictation.state === 'listening') {
          run = () => void this.dictation.cancel();
        } else if (mod && e.altKey && !e.shiftKey && key === 's') {
          run = () => void this.syncNow();
        } else if (key === 'escape' && this.findbar.isOpen) {
          run = () => this.findbar.close();
        }
        if (run) {
          e.preventDefault();
          e.stopPropagation();
          closeOverlay();
          run();
        }
      },
      true,
    );
  }
}

/** Notes anywhere in the tree (hidden folders like .trash are already left out). */
function countNotes(entries: Entry[]): number {
  return entries.reduce((n, e) => n + (e.isDir ? countNotes(e.children ?? []) : 1), 0);
}
