/**
 * Re-order nspell's suggestions so the most likely fix comes first (it is the
 * one the left-click card offers). nspell lists them in an arbitrary order
 * ("wrld" gives "weld" before "world"). Fewest edits wins, counting a swap of
 * two neighbouring letters as one; ties go to a fix with the same letters
 * (swapped), then to one that only adds letters
 * (a skipped key is the commonest typo), then to one that keeps the first
 * letter and the case, then to nspell's own order.
 */
export function rankSuggestions(typo: string, suggestions: string[]): string[] {
  const t = typo.toLowerCase();
  const score = (s: string, i: number) => {
    const c = s.toLowerCase();
    return [distance(t, c), sameLetters(t, c) ? 0 : 1, isSubsequence(t, c) ? 0 : 1, c[0] === t[0] ? 0 : 1, sameCase(typo, s) ? 0 : 1, i];
  };
  return suggestions
    .map((s, i) => ({ s, k: score(s, i) }))
    .sort((a, b) => {
      for (let i = 0; i < a.k.length; i++) if (a.k[i] !== b.k[i]) return a.k[i] - b.k[i];
      return 0;
    })
    .map((x) => x.s);
}

function sameLetters(a: string, b: string) {
  return [...a].sort().join('') === [...b].sort().join('');
}

function sameCase(a: string, b: string) {
  const cap = (x: string) => x[0] !== x[0].toLowerCase();
  return cap(a) === cap(b);
}

function isSubsequence(short: string, long: string) {
  let i = 0;
  for (const ch of long) if (ch === short[i]) i++;
  return i === short.length;
}

/** Optimal string alignment distance (Damerau-Levenshtein without repeats). */
export function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}
