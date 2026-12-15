import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryBackend } from '../src/backend/memory';
import type { SyncResult } from '../src/backend';
import { FOCUS_THROTTLE_MS, SyncController, conflictCopyName, describe as describeResult, statusDetail, statusLabel, type SyncStatus } from '../src/sync';

const OK: SyncResult = { committed: true, changed: [], conflicts: [], pushed: true };

function setup(syncNow: () => Promise<SyncResult> = async () => OK) {
  const backend = new MemoryBackend(false);
  backend.syncNow = vi.fn(syncNow);
  let t = 1_000_000;
  const statuses: SyncStatus[] = [];
  const hooks = {
    beforeSync: vi.fn(async () => {}),
    afterSync: vi.fn(async () => {}),
    onStatus: (s: SyncStatus) => statuses.push(s),
  };
  const ctl = new SyncController(backend, hooks, () => t);
  return { backend, ctl, hooks, statuses, tick: (ms: number) => (t += ms) };
}

afterEach(() => vi.useRealTimers());

describe('SyncController', () => {
  it('stays off until set up', async () => {
    const { ctl, backend } = setup();
    await ctl.init(5);
    expect(ctl.enabled).toBe(false);
    expect(await ctl.run('manual')).toBeNull();
    expect(backend.syncNow).not.toHaveBeenCalled();
    ctl.stop();
  });

  it('saves first, syncs, then reloads', async () => {
    const order: string[] = [];
    const { ctl, hooks } = setup(async () => (order.push('sync'), OK));
    hooks.beforeSync.mockImplementation(async () => void order.push('save'));
    hooks.afterSync.mockImplementation(async () => void order.push('reload'));
    await ctl.setup('git@example.com:me/notes.git');
    await ctl.run('manual');
    expect(order).toEqual(['save', 'sync', 'reload']);
    expect(ctl.status.phase).toBe('idle');
    expect(statusLabel(ctl.status)).toBe('Synced');
    ctl.stop();
  });

  it('shares one run between overlapping triggers', async () => {
    let release!: () => void;
    const { ctl, backend } = setup(() => new Promise((r) => (release = () => r(OK))));
    await ctl.setup('x');
    const a = ctl.run('timer');
    const b = ctl.run('manual');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    release();
    expect(await a).toBe(await b);
    expect(backend.syncNow).toHaveBeenCalledTimes(1);
    ctl.stop();
  });

  it('throttles focus syncs but not manual ones', async () => {
    const { ctl, backend, tick } = setup();
    await ctl.setup('x');
    await ctl.run('focus');
    await ctl.run('focus');
    expect(backend.syncNow).toHaveBeenCalledTimes(1);
    await ctl.run('manual');
    expect(backend.syncNow).toHaveBeenCalledTimes(2);
    tick(FOCUS_THROTTLE_MS + 1);
    await ctl.run('focus');
    expect(backend.syncNow).toHaveBeenCalledTimes(3);
    ctl.stop();
  });

  it('reports offline and errors without throwing', async () => {
    const { ctl } = setup(async () => {
      throw new Error("Offline: couldn't reach the sync remote");
    });
    await ctl.setup('x');
    expect(await ctl.run('manual')).toBeNull();
    expect(ctl.status.phase).toBe('offline');
    expect(statusLabel(ctl.status)).toBe('Offline');

    const other = setup(async () => {
      throw 'fatal: boom';
    });
    await other.ctl.setup('x');
    await other.ctl.run('manual');
    expect(other.ctl.status).toMatchObject({ phase: 'error', message: 'fatal: boom' });
    ctl.stop();
    other.ctl.stop();
  });

  it('syncs on a timer at the chosen interval', async () => {
    vi.useFakeTimers();
    const { ctl, backend } = setup();
    await ctl.setup('x');
    ctl.setInterval(5);
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 10);
    expect(backend.syncNow).toHaveBeenCalledTimes(1);
    ctl.setInterval(0);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(backend.syncNow).toHaveBeenCalledTimes(1);
    ctl.stop();
  });

  it('syncs once on start when already set up', async () => {
    const { ctl, backend } = setup();
    await backend.syncSetup('x');
    await ctl.init(0);
    await vi.waitFor(() => expect(backend.syncNow).toHaveBeenCalledTimes(1));
    ctl.stop();
  });
});

describe('sync helpers', () => {
  it('never says "Synced" when this computer has no sync URL', () => {
    const s: SyncStatus = { phase: 'idle', lastSynced: 1, message: '' };
    const local = { gitInstalled: true, repo: true, remote: '', branch: 'main' };
    expect(statusLabel(s, local)).toBe('Local only');
    expect(statusDetail(s, local)).toContain('No sync URL');
    const remote = { ...local, remote: 'git@github.com:me/notes.git' };
    expect(statusLabel(s, remote)).toBe('Synced');
    expect(statusDetail(s, remote)).toContain('with git@github.com:me/notes.git');
  });

  it('names conflict copies next to the note, uniquely', () => {
    const d = new Date(2026, 11, 11, 9, 5);
    expect(conflictCopyName('Ideas/Plan.md', d, new Set())).toBe('Ideas/Plan (conflict 2026-12-11 09.05).md');
    expect(conflictCopyName('Plan.md', d, new Set(['plan (conflict 2026-12-11 09.05).md']))).toBe('Plan (conflict 2026-12-11 09.05 2).md');
  });

  it('describes what a sync did', () => {
    expect(describeResult(OK)).toBe('');
    expect(describeResult({ ...OK, changed: ['a.md', 'b.md'], conflicts: ['a (conflict).md'] })).toBe(
      '2 notes updated from your other device, 1 conflict copy kept',
    );
  });

  it('memory backend refuses option-like remotes', async () => {
    await expect(new MemoryBackend(false).syncSetup('--upload-pack=x')).rejects.toThrow();
  });
});
