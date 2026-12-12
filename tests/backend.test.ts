import { describe, it, expect } from 'vitest';
import { MemoryBackend } from '../src/backend/memory';
import { slugTitle, uniqueName } from '../src/backend/paths';
import { normalizeSettings, DEFAULT_SETTINGS } from '../src/settings';

describe('MemoryBackend', () => {
  it('moves folders with their notes and trashes without deleting', async () => {
    const b = new MemoryBackend(false);
    await b.writeNote('A/one.md', 'zebra');
    await b.rename('A', 'B');
    expect(await b.readNote('B/one.md')).toBe('zebra');
    await expect(b.rename('Welcome.md', 'B/one.md')).rejects.toThrow();
    await b.trash('B/one.md');
    const tree = await b.listTree();
    expect(JSON.stringify(tree)).not.toContain('one.md');
    expect(await b.readNote('.trash/one.md')).toBe('zebra');
    expect(await b.search('zebra')).toEqual([]);
  });
});

describe('paths', () => {
  it('makes safe, unique names', () => {
    expect(slugTitle('a/b: c?')).toBe('ab c');
    expect(slugTitle('   ')).toBe('Untitled');
    // Windows-safe, so synced notes check out on both machines.
    expect(slugTitle('Plans...')).toBe('Plans');
    expect(slugTitle('CON')).toBe('CON note');
    expect(slugTitle('Console log')).toBe('Console log');
    expect(slugTitle('What? <Why>|')).toBe('What Why');
    expect(uniqueName('Untitled', '.md', new Set(['untitled.md', 'untitled 2.md']))).toBe('Untitled 3.md');
  });
});

describe('settings', () => {
  it('ignores bad values and clamps sizes', () => {
    const s = normalizeSettings({ theme: 'neon', fontSize: 99, spellcheck: 'yes', lineWidth: 'wide' });
    expect(s.theme).toBe('dark');
    expect(s.fontSize).toBe(32);
    expect(s.spellcheck).toBe(DEFAULT_SETTINGS.spellcheck);
    expect(s.lineWidth).toBe('wide');
  });
});
