import type { Entry } from './backend';

export type SortBy = 'name' | 'modified';

/**
 * Order for the files screen. Pinned notes come first. By last edit (newest
 * first) folders and notes are mixed together, a folder counting as new as the
 * newest note inside it; by name, folders come first, A-Z. Returns a new tree.
 */
export function sortTree(entries: Entry[], sortBy: SortBy, pinned: Iterable<string> = []): Entry[] {
  const pins = [...pinned];
  const pinRank = (e: Entry) => (e.isDir ? -1 : pins.indexOf(e.path));
  const sorted = [...entries].map((e) => (e.isDir ? { ...e, children: sortTree(e.children ?? [], sortBy, pins) } : e));
  const newest = (e: Entry): number =>
    e.isDir ? Math.max(e.modified, ...(e.children ?? []).map(newest)) : e.modified;
  sorted.sort((a, b) => {
    const pa = pinRank(a), pb = pinRank(b);
    if (pa !== pb && (pa >= 0 || pb >= 0)) return pa < 0 ? 1 : pb < 0 ? -1 : pa - pb;
    if (sortBy === 'modified') {
      const d = newest(b) - newest(a);
      if (d) return d;
    } else if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
  return sorted;
}

export function flattenNotes(entries: Entry[]): Entry[] {
  return entries.flatMap((e) => (e.isDir ? flattenNotes(e.children ?? []) : [e]));
}

/** Keep a list of paths valid after `from` (a note or folder) is renamed to `to`. */
export function remapPaths(paths: string[], from: string, to: string): string[] {
  return paths.map((p) => (p === from ? to : p.startsWith(from + '/') ? to + p.slice(from.length) : p));
}

/** Drop `path` and anything inside it. */
export function dropPaths(paths: string[], path: string): string[] {
  return paths.filter((p) => p !== path && !p.startsWith(path + '/'));
}

/** `Daily/2026-12-12.md` in local time. */
export function dailyNotePath(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Daily/${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.md`;
}

export function dailyNoteHeading(d = new Date()): string {
  return d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}
