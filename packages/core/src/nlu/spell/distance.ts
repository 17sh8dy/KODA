/** Edit distances used by spelling correction and fuzzy symbol matching. */

const ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
const POSITION = new Map<string, [number, number]>();
ROWS.forEach((row, r) => [...row].forEach((ch, c) => POSITION.set(ch, [r, c])));

/** True when two letters are neighbours on a QWERTY keyboard (rows are offset by about half a key). */
export function keyboardAdjacent(a: string, b: string): boolean {
  const pa = POSITION.get(a);
  const pb = POSITION.get(b);
  if (!pa || !pb || a === b) return false;
  const dr = pb[0] - pa[0];
  const dc = pb[1] - pa[1];
  if (dr === 0) return Math.abs(dc) === 1;
  if (dr === 1) return dc === 0 || dc === -1;
  if (dr === -1) return dc === 0 || dc === 1;
  return false;
}

const VOWELS = new Set([..."aeiouy"]);

/** Unit-cost Levenshtein distance (insert, delete, substitute). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length]!;
}

/** Unit-cost optimal-string-alignment (restricted Damerau-Levenshtein) distance. */
export function osaDistance(a: string, b: string): number {
  return weightedOsa(a, b, false);
}

/**
 * Damerau-Levenshtein (OSA) with costs modelling common typing errors:
 * transposition 0.5, doubled/undoubled letter 0.5, keyboard-adjacent substitution 0.6,
 * vowel-for-vowel 0.75, other substitution 1, other insertion/deletion 1.
 */
export function weightedDistance(a: string, b: string): number {
  return weightedOsa(a, b, true);
}

function weightedOsa(a: string, b: string, weighted: boolean): number {
  if (a === b) return 0;
  const n = a.length;
  const m = b.length;
  const d: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  const del = (i: number) => (weighted && i >= 2 && a[i - 1] === a[i - 2] ? 0.5 : 1);
  const ins = (j: number) => (weighted && j >= 2 && b[j - 1] === b[j - 2] ? 0.5 : 1);
  for (let i = 1; i <= n; i++) d[i]![0] = d[i - 1]![0]! + del(i);
  for (let j = 1; j <= m; j++) d[0]![j] = d[0]![j - 1]! + ins(j);
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const x = a[i - 1]!;
      const y = b[j - 1]!;
      let sub = 0;
      if (x !== y) {
        sub = !weighted ? 1 : keyboardAdjacent(x, y) ? 0.6 : VOWELS.has(x) && VOWELS.has(y) ? 0.75 : 1;
      }
      let best = Math.min(d[i - 1]![j]! + del(i), d[i]![j - 1]! + ins(j), d[i - 1]![j - 1]! + sub);
      if (i > 1 && j > 1 && x === b[j - 2] && a[i - 2] === y && x !== y) {
        best = Math.min(best, d[i - 2]![j - 2]! + (weighted ? 0.5 : 1));
      }
      d[i]![j] = best;
    }
  }
  return d[n]![m]!;
}
