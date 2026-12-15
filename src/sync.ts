import type { Backend, SyncInfo, SyncResult } from './backend';

export type SyncPhase = 'off' | 'idle' | 'syncing' | 'offline' | 'error';
export type SyncReason = 'start' | 'timer' | 'focus' | 'quit' | 'manual';

export interface SyncStatus {
  phase: SyncPhase;
  /** Unix ms of the last successful sync. */
  lastSynced: number | null;
  message: string;
}

export interface SyncHooks {
  /** Save the open note so the sync commits it. */
  beforeSync(): Promise<void>;
  /** Reload whatever the other device changed. */
  afterSync(result: SyncResult): Promise<void>;
  onStatus(status: SyncStatus): void;
}

/** Don't sync on every alt-tab: focus syncs at most this often. */
export const FOCUS_THROTTLE_MS = 30_000;

/**
 * Decides *when* to sync (timer, window focus, quit, "Sync now") and keeps
 * the status the top bar shows. The backend does the actual git work.
 */
export class SyncController {
  info: SyncInfo | null = null;
  status: SyncStatus = { phase: 'off', lastSynced: null, message: '' };
  private running: Promise<SyncResult | null> | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private lastAttempt = 0;
  private intervalMin = 0;

  constructor(
    private backend: Backend,
    private hooks: SyncHooks,
    private now: () => number = Date.now,
  ) {}

  get enabled() {
    return !!this.info?.repo;
  }

  async init(intervalMin: number) {
    this.info = await this.backend.syncInfo().catch(() => null);
    this.setInterval(intervalMin);
    if (this.enabled) {
      this.set({ phase: 'idle' });
      void this.run('start');
    }
  }

  setInterval(minutes: number) {
    this.intervalMin = minutes;
    clearInterval(this.timer);
    this.timer = undefined;
    if (minutes > 0) this.timer = setInterval(() => void this.run('timer'), minutes * 60_000);
  }

  stop() {
    clearInterval(this.timer);
  }

  async setup(remote: string): Promise<SyncInfo> {
    this.info = await this.backend.syncSetup(remote);
    this.setInterval(this.intervalMin);
    this.set({ phase: 'idle', message: '' });
    return this.info;
  }

  /** Sync now. Concurrent calls share one run; focus syncs are throttled. */
  run(reason: SyncReason): Promise<SyncResult | null> {
    if (!this.enabled) return Promise.resolve(null);
    if (this.running) return this.running;
    if (reason === 'focus' && this.now() - this.lastAttempt < FOCUS_THROTTLE_MS) return Promise.resolve(null);
    this.lastAttempt = this.now();
    this.running = this.doRun().finally(() => (this.running = null));
    return this.running;
  }

  private async doRun(): Promise<SyncResult | null> {
    this.set({ phase: 'syncing', message: '' });
    try {
      await this.hooks.beforeSync();
      const result = await this.backend.syncNow();
      this.set({ phase: 'idle', lastSynced: this.now(), message: describe(result) });
      await this.hooks.afterSync(result);
      return result;
    } catch (err) {
      const message = String(err instanceof Error ? err.message : err);
      this.set({ phase: message.startsWith('Offline') ? 'offline' : 'error', message });
      return null;
    }
  }

  private set(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch };
    this.hooks.onStatus(this.status);
  }
}

export function describe(r: SyncResult): string {
  const parts: string[] = [];
  if (r.changed.length) parts.push(`${r.changed.length} ${r.changed.length === 1 ? 'note' : 'notes'} updated from your other device`);
  if (r.conflicts.length) parts.push(`${r.conflicts.length} conflict ${r.conflicts.length === 1 ? 'copy' : 'copies'} kept`);
  return parts.join(', ');
}

/** Short label for the top bar. */
export function statusLabel(s: SyncStatus, info: SyncInfo | null = null): string {
  // Without a remote nothing leaves this computer: never call that "Synced".
  if (info?.repo && !info.remote && s.phase === 'idle') return 'Local only';
  switch (s.phase) {
    case 'off':
      return '';
    case 'syncing':
      return 'Syncing…';
    case 'offline':
      return 'Offline';
    case 'error':
      return 'Sync failed';
    case 'idle':
      return s.lastSynced ? 'Synced' : 'Sync on';
  }
}

/** Tooltip for the top bar. */
export function statusDetail(s: SyncStatus, info: SyncInfo | null): string {
  const when = s.lastSynced ? `Last synced ${new Date(s.lastSynced).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Not synced yet';
  const where = info?.remote ? ` with ${info.remote}` : '';
  if (info?.repo && !info.remote && s.phase === 'idle') {
    return 'No sync URL on this computer: notes stay here (local history only).\nPaste the repo URL in Settings > Sync to sync with your other devices.';
  }
  const lines = [s.phase === 'idle' ? when + where : s.message || when, s.phase === 'idle' && s.message ? s.message : '', 'Click to sync now'];
  return lines.filter(Boolean).join('\n');
}

/** "Ideas/Plan.md" -> "Ideas/Plan (conflict 2026-12-11 17.55).md" */
export function conflictCopyName(path: string, date: Date, taken: Set<string>): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}.${pad(date.getMinutes())}`;
  const slash = path.lastIndexOf('/');
  const dir = slash >= 0 ? path.slice(0, slash + 1) : '';
  const name = path.slice(slash + 1);
  const dot = name.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let n = 1; ; n++) {
    const candidate = `${stem} (conflict ${stamp}${n === 1 ? '' : ` ${n}`})${ext}`;
    if (!taken.has(candidate.toLowerCase())) return dir + candidate;
  }
}
