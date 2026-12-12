import { describe, it, expect } from 'vitest';
import { MemoryBackend } from '../src/backend/memory';
import { changedLines, versionTime } from '../src/ui/history';

describe('version history', () => {
  it('memory backend keeps previous contents, newest first', async () => {
    const b = new MemoryBackend(false);
    await b.writeNote('n.md', 'one');
    await b.writeNote('n.md', 'two');
    await b.writeNote('n.md', 'two'); // unchanged: no new version
    await b.writeNote('n.md', 'three');
    const versions = await b.noteHistory('n.md');
    expect(versions).toHaveLength(2);
    expect(await b.noteVersion(versions[0])).toBe('two');
    expect(await b.noteVersion(versions[1])).toBe('one');
  });

  it('marks lines that changed since', () => {
    expect([...changedLines('a\nb\n\nc', 'a\nc')]).toEqual([1]);
  });

  it('formats times relative to today', () => {
    const now = new Date(2026, 11, 12, 15, 0);
    expect(versionTime(new Date(2026, 11, 12, 9, 5).getTime(), now)).toMatch(/^Today /);
    expect(versionTime(new Date(2026, 11, 11, 9, 5).getTime(), now)).toMatch(/^Yesterday /);
    expect(versionTime(new Date(2025, 0, 2).getTime(), now)).toMatch(/2025/);
  });
});
