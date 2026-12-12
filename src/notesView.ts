import type { Entry } from './backend';

export type SortBy = 'name' | 'modified';

/** Folders first, then by name (A-Z) or by last edit (newest first). Returns a new tree. */
export function sortTree(entries: Entry[], sortBy: SortBy): Entry[] {
  const sorted = [...entries].map((e) => (e.isDir ? { ...e, children: sortTree(e.children ?? [], sortBy) } : e));
  const newest = (e: Entry): number =>
    e.isDir ? Math.max(e.modified, ...(e.children ?? []).map(newest)) : e.modified;
  sorted.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    if (sortBy === 'modified') {
      const d = newest(b) - newest(a);
      if (d) return d;
    }
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
  return sorted;
}

export function flattenNotes(entries: Entry[]): Entry[] {
  return entries.flatMap((e) => (e.isDir ? flattenNotes(e.children ?? []) : [e]));
}

/** The `n` most recently edited notes, skipping pinned ones (they're already on show). */
export function recentNotes(entries: Entry[], n: number, skip: Iterable<string> = []): Entry[] {
  const skipSet = new Set(skip);
  return flattenNotes(entries)
    .filter((e) => !skipSet.has(e.path))
    .sort((a, b) => b.modified - a.modified)
    .slice(0, n);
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
