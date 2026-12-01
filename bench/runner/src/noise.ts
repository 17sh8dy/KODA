/**
 * Seeded synthetic misspelling generator. Deterministic: same text, rate, seed → same output.
 *
 * Note: keyboard-adjacent substitutions here use their own QWERTY map, independent of the
 * corrector's, but both model the same physical keyboard — results on synthetic noise are
 * therefore somewhat favourable to keyboard-weighted correction. Real misspellings are measured
 * separately (dev/misspelled.jsonl and the held-out set).
 */

/** mulberry32: small, fast, well-distributed 32-bit PRNG. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
const NEIGHBOURS = new Map<string, string>();
ROWS.forEach((row, r) => {
  for (let c = 0; c < row.length; c++) {
    let near = "";
    for (const [dr, dc] of [[0, -1], [0, 1], [-1, 0], [-1, 1], [1, -1], [1, 0]] as const) {
      const ch = ROWS[r + dr]?.[c + dc];
      if (ch) near += ch;
    }
    NEIGHBOURS.set(row[c]!, near);
  }
});

export interface NoiseOptions {
  /** Probability that an eligible word receives one edit. */
  readonly rate: number;
  /** Also corrupt identifier-like words (camelCase, digits, underscores). */
  readonly identifiers: boolean;
}

export interface NoiseChange {
  readonly from: string;
  readonly to: string;
}

const pick = <T>(items: readonly T[], rng: () => number): T => items[Math.floor(rng() * items.length)]!;

const isIdentifierLike = (word: string) => /[A-Z]/.test(word.slice(1)) || /[_\d]/.test(word);

/** Applies one random edit to a lowercase-letter position of `word`. */
export function corruptWord(word: string, rng: () => number): string {
  const positions = [...word].flatMap((ch, i) => (/[a-z]/.test(ch) ? [i] : []));
  if (positions.length === 0) return word;
  const i = pick(positions, rng);
  const ch = word[i]!;
  const kind = pick(["substitute", "delete", "insert", "transpose", "double"] as const, rng);
  switch (kind) {
    case "substitute":
      return word.slice(0, i) + pick([...(NEIGHBOURS.get(ch) ?? ch)], rng) + word.slice(i + 1);
    case "delete":
      return word.length > 2 ? word.slice(0, i) + word.slice(i + 1) : word;
    case "insert":
      return word.slice(0, i) + pick([...(NEIGHBOURS.get(ch) ?? ch)], rng) + word.slice(i);
    case "transpose":
      return i + 1 < word.length ? word.slice(0, i) + word[i + 1] + ch + word.slice(i + 2) : word;
    case "double":
      return word[i + 1] === ch ? word.slice(0, i) + word.slice(i + 1) : word.slice(0, i + 1) + ch + word.slice(i + 1);
  }
}

/** Corrupts eligible words (letters only, length ≥ 3) with probability `rate`. */
export function applyNoise(text: string, options: NoiseOptions, rng: () => number): { text: string; changes: NoiseChange[] } {
  const changes: NoiseChange[] = [];
  const out = text.replace(/[A-Za-z][A-Za-z0-9_]*/g, (word) => {
    if (word.length < 3) return word;
    if (!options.identifiers && isIdentifierLike(word)) return word;
    if (rng() >= options.rate) return word;
    const corrupted = corruptWord(word, rng);
    if (corrupted !== word) changes.push({ from: word, to: corrupted });
    return corrupted;
  });
  return { text: out, changes };
}
