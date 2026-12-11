/**
 * Fit a dictated phrase into the text around the cursor: add the spaces a
 * person would type and capitalise at the start of a sentence.
 * `before` and `after` are the text in the same paragraph on either side.
 */
export function fitDictation(before: string, text: string, after: string): string {
  let out = text.trim().replace(/\s+/g, ' ');
  if (!out) return '';
  const prev = before.replace(/[ \t]+$/, '');
  const sentenceStart = prev === '' || /[.!?]["')\]]?$/.test(prev);
  if (sentenceStart) out = out[0].toUpperCase() + out.slice(1);
  if (before !== '' && !/\s$/.test(before) && !/^[.,!?;:)]/.test(out)) out = ' ' + out;
  if (after !== '' && /^[\p{L}\p{N}]/u.test(after)) out += ' ';
  return out;
}

/** `75 MB` style size for the download prompt. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

/** `0:07`, `1:23` */
export function formatElapsed(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
