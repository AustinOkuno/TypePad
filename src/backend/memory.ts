import type { NoteVersion, Backend, Entry, SearchHit, SyncInfo, SyncResult } from './types';
import { basename, dirname } from './paths';
import { WELCOME } from '../welcome';
import { FakeDictation } from '../dictation/fake';

const KEY = 'typepad.memory.v1';

interface Store {
  files: Record<string, { content: string; modified: number }>;
  dirs: string[];
  /** Pictures as base64. Not listed: the files screen shows only notes. */
  images?: Record<string, string>;
  settings: Record<string, unknown>;
  /** Simulates a notes folder that was moved away (for tests). */
  dirMissing?: boolean;
  /** Simulated git sync: set once sync is set up. */
  sync?: { remote: string };
  /** Simulated history: previous contents per path, oldest first. */
  history?: Record<string, { id: string; time: number; content: string }[]>;
}


function seed(): Store {
  const now = Date.now();
  return {
    files: {
      'Welcome.md': { content: WELCOME, modified: now },
      'Ideas/App ideas.md': { content: '# App ideas\n\n- A notes app that stays out of the way\n', modified: now - 60_000 },
    },
    dirs: ['Ideas'],
    settings: {},
  };
}

export class MemoryBackend implements Backend {
  readonly kind = 'memory' as const;
  readonly dictation = new FakeDictation();
  private store: Store;

  constructor(private persist = typeof localStorage !== 'undefined') {
    let loaded: Store | null = null;
    if (persist) {
      try {
        loaded = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      } catch {
        loaded = null;
      }
    }
    this.store = loaded ?? seed();
  }

  private save() {
    if (this.persist) localStorage.setItem(KEY, JSON.stringify(this.store));
  }

  private exists(path: string) {
    return path in this.store.files || this.store.dirs.includes(path);
  }

  async notesDir() {
    return '(browser storage)';
  }

  async notesDirExists() {
    return !this.store.dirMissing;
  }

  async createNotesDir() {
    this.store.dirMissing = false;
    this.save();
  }

  async listTree(): Promise<Entry[]> {
    const root: Entry[] = [];
    const dirNodes = new Map<string, Entry>();
    const ensureDir = (path: string): Entry[] => {
      if (!path) return root;
      let node = dirNodes.get(path);
      if (!node) {
        node = { name: basename(path), path, isDir: true, modified: 0, children: [] };
        dirNodes.set(path, node);
        ensureDir(dirname(path)).push(node);
      }
      return node.children!;
    };
    for (const d of this.store.dirs) if (!d.startsWith('.trash')) ensureDir(d);
    for (const [path, f] of Object.entries(this.store.files)) {
      if (path.startsWith('.trash/')) continue;
      ensureDir(dirname(path)).push({ name: basename(path), path, isDir: false, modified: f.modified });
    }
    return root;
  }

  async readNote(path: string) {
    const f = this.store.files[path];
    if (!f) throw new Error(`Not found: ${path}`);
    return f.content;
  }

  async writeNote(path: string, content: string) {
    if (this.store.dirMissing) throw new Error('Your notes folder is missing');
    const parent = dirname(path);
    if (parent && !this.store.dirs.includes(parent)) await this.createFolder(parent);
    const prev = this.store.files[path];
    if (prev && prev.content !== content) {
      const versions = ((this.store.history ??= {})[path] ??= []);
      versions.push({ id: `v${Date.now()}-${versions.length}`, time: prev.modified, content: prev.content });
      versions.splice(0, Math.max(0, versions.length - 30));
    }
    this.store.files[path] = { content, modified: Date.now() };
    this.save();
  }

  async readImage(path: string) {
    const data = this.store.images?.[path];
    if (!data) throw new Error(`Not found: ${path}`);
    const ext = path.split('.').pop()!.toLowerCase();
    return `data:image/${{ jpg: 'jpeg', svg: 'svg+xml' }[ext] ?? ext};base64,${data}`;
  }

  async writeImage(path: string, data: string) {
    if (this.store.dirMissing) throw new Error('Your notes folder is missing');
    const images = (this.store.images ??= {});
    if (images[path]) throw new Error(`Already exists: ${path}`);
    images[path] = data;
    this.save();
  }

  /** Browsers put pictures in the paste event itself. */
  async clipboardPictures(): Promise<string[]> {
    return [];
  }

  async noteHistory(path: string): Promise<NoteVersion[]> {
    const versions = this.store.history?.[path] ?? [];
    return versions.map((v) => ({ id: v.id, time: v.time, label: 'Saved', path })).reverse();
  }

  async noteVersion(version: NoteVersion): Promise<string> {
    const v = this.store.history?.[version.path]?.find((x) => x.id === version.id);
    if (!v) throw new Error('That version is gone');
    return v.content;
  }

  async createFolder(path: string) {
    const parts = path.split('/');
    for (let i = 1; i <= parts.length; i++) {
      const p = parts.slice(0, i).join('/');
      if (!this.store.dirs.includes(p)) this.store.dirs.push(p);
    }
    this.save();
  }

  async rename(from: string, to: string) {
    if (from === to) return;
    if (this.exists(to)) throw new Error(`Already exists: ${to}`);
    if (this.store.files[from]) {
      this.store.files[to] = this.store.files[from];
      delete this.store.files[from];
    } else {
      this.store.dirs = this.store.dirs.map((d) => (d === from || d.startsWith(from + '/') ? to + d.slice(from.length) : d));
      for (const p of Object.keys(this.store.files)) {
        if (p.startsWith(from + '/')) {
          this.store.files[to + p.slice(from.length)] = this.store.files[p];
          delete this.store.files[p];
        }
      }
    }
    this.save();
  }

  async trash(path: string) {
    let target = `.trash/${basename(path)}`;
    for (let n = 2; this.exists(target); n++) target = `.trash/${n} ${basename(path)}`;
    if (!this.store.dirs.includes('.trash')) this.store.dirs.push('.trash');
    await this.rename(path, target);
    return target;
  }

  async search(query: string): Promise<SearchHit[]> {
    const q = query.toLowerCase();
    if (!q) return [];
    const hits: SearchHit[] = [];
    for (const [path, f] of Object.entries(this.store.files)) {
      if (path.startsWith('.trash/')) continue;
      if (basename(path).toLowerCase().includes(q)) hits.push({ path, line: 0, snippet: basename(path) });
      f.content.split('\n').forEach((line, i) => {
        if (line.toLowerCase().includes(q)) hits.push({ path, line: i + 1, snippet: line.trim().slice(0, 160) });
      });
    }
    return hits.slice(0, 200);
  }

  async previews(paths: string[]) {
    const out: Record<string, string> = {};
    for (const p of paths) if (this.store.files[p]) out[p] = this.store.files[p].content.slice(0, 400);
    return out;
  }

  async loadSettings() {
    return { ...this.store.settings };
  }

  async saveSettings(settings: Record<string, unknown>) {
    this.store.settings = { ...settings };
    this.save();
  }

  async print() {
    window.print();
  }

  async syncInfo(): Promise<SyncInfo> {
    const sync = this.store.sync;
    return { gitInstalled: true, repo: !!sync, remote: sync?.remote ?? '', branch: sync ? 'main' : '' };
  }

  async syncSetup(remote: string) {
    if (remote.trim().startsWith('-')) throw new Error("That doesn't look like a git URL");
    this.store.sync = { remote: remote.trim() };
    this.save();
    return this.syncInfo();
  }

  /** Pretends to sync. A remote containing "offline" simulates no network (for tests). */
  async syncNow(): Promise<SyncResult> {
    const sync = this.store.sync;
    if (!sync) throw new Error('Sync isn\'t set up yet. Open Settings to set it up');
    await new Promise((r) => setTimeout(r, 150));
    if (sync.remote.includes('offline')) throw new Error("Offline: couldn't reach the sync remote");
    return { committed: true, changed: [], conflicts: [], pushed: !!sync.remote };
  }
}
