import { describe, it, expect } from 'vitest';
import type { Entry } from '../src/backend';
import { sortTree, remapPaths, dropPaths, dailyNotePath } from '../src/notesView';

const f = (path: string, modified: number): Entry => ({ name: path.split('/').pop()!, path, isDir: false, modified });
const tree: Entry[] = [
  f('b.md', 30),
  { name: 'Z', path: 'Z', isDir: true, modified: 1, children: [f('Z/new.md', 99), f('Z/a.md', 5)] },
  f('a10.md', 10),
  f('a2.md', 20),
  { name: 'A', path: 'A', isDir: true, modified: 1, children: [] },
];

describe('notes view', () => {
  it('by name: folders first, natural order', () => {
    expect(sortTree(tree, 'name').map((e) => e.name)).toEqual(['A', 'Z', 'a2.md', 'a10.md', 'b.md']);
  });

  it('by last edit: folders and notes mixed, a folder as new as its newest note', () => {
    const byTime = sortTree(tree, 'modified');
    expect(byTime.map((e) => e.name)).toEqual(['Z', 'b.md', 'a2.md', 'a10.md', 'A']);
    expect(byTime[0].children!.map((e) => e.name)).toEqual(['new.md', 'a.md']);
  });

  it('pinned notes come first in their own folder, in pin order', () => {
    expect(sortTree(tree, 'modified', ['a10.md', 'a2.md']).map((e) => e.name)).toEqual(['a10.md', 'a2.md', 'Z', 'b.md', 'A']);
    expect(sortTree(tree, 'name', ['Z/a.md'])[1].children!.map((e) => e.name)).toEqual(['a.md', 'new.md']);
  });

  it('keeps pins valid through renames and trash', () => {
    const pins = ['Z/a.md', 'b.md', 'Zed.md'];
    expect(remapPaths(pins, 'Z', 'Y')).toEqual(['Y/a.md', 'b.md', 'Zed.md']);
    expect(dropPaths(pins, 'Z')).toEqual(['b.md', 'Zed.md']);
  });

  it('names daily notes by local date', () => {
    expect(dailyNotePath(new Date(2026, 0, 5))).toBe('Daily/2026-01-05.md');
  });
});
