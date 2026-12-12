export function basename(path: string): string {
  const i = path.lastIndexOf('/');
  return i === -1 ? path : path.slice(i + 1);
}

export function dirname(path: string): string {
  const i = path.lastIndexOf('/');
  return i === -1 ? '' : path.slice(0, i);
}

export function join(...parts: string[]): string {
  return parts.filter(Boolean).join('/').replace(/\/+/g, '/');
}

export function stripExt(name: string): string {
  return name.replace(/\.(md|markdown|txt)$/i, '');
}

/** Turn a title into a safe file name, keeping it readable. */
export function slugTitle(title: string): string {
  // Strip characters Windows (and sync to Windows) can't use, and trailing dots.
  const cleaned = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  let name = (cleaned || 'Untitled').slice(0, 80).trim();
  // Names Windows reserves for devices (CON, NUL, COM1…), even with an extension.
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(name)) name = `${name} note`;
  return name;
}

/** Pick `base.md`, `base 2.md`, `base 3.md`… so nothing is overwritten. */
export function uniqueName(base: string, ext: string, taken: Set<string>): string {
  let candidate = `${base}${ext}`;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${base} ${n}${ext}`;
  return candidate;
}
