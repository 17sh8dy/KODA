import { osaDistance } from "./distance.js";

/**
 * SymSpell (symmetric delete spelling correction, Garbe 2012): precomputes deletions of every
 * dictionary word so that candidates within edit distance k are found by lookup instead of a scan.
 */
export class SymSpell {
  readonly #deletes = new Map<string, string[]>();
  readonly #words = new Set<string>();

  constructor(readonly maxDistance = 2) {}

  add(word: string): void {
    if (this.#words.has(word)) return;
    this.#words.add(word);
    for (const variant of this.#variants(word)) {
      const list = this.#deletes.get(variant);
      if (list) list.push(word);
      else this.#deletes.set(variant, [word]);
    }
  }

  has(word: string): boolean {
    return this.#words.has(word);
  }

  get size(): number {
    return this.#words.size;
  }

  /** Dictionary words within `maxDistance` (OSA) of `input`, closest first, then alphabetical. */
  lookup(input: string, maxDistance = this.maxDistance): { word: string; distance: number }[] {
    const found = new Map<string, number>();
    for (const variant of this.#variants(input, maxDistance)) {
      for (const word of this.#deletes.get(variant) ?? []) {
        if (found.has(word) || Math.abs(word.length - input.length) > maxDistance) continue;
        const distance = osaDistance(input, word);
        if (distance <= maxDistance) found.set(word, distance);
      }
    }
    return [...found.entries()]
      .map(([word, distance]) => ({ word, distance }))
      .sort((a, b) => a.distance - b.distance || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
  }

  /** The word itself plus all strings reachable by deleting up to `depth` characters. */
  #variants(word: string, depth = this.maxDistance): Set<string> {
    const out = new Set([word]);
    let frontier = [word];
    for (let d = 0; d < depth; d++) {
      const next: string[] = [];
      for (const w of frontier) {
        if (w.length <= 1) continue;
        for (let i = 0; i < w.length; i++) {
          const v = w.slice(0, i) + w.slice(i + 1);
          if (!out.has(v)) {
            out.add(v);
            next.push(v);
          }
        }
      }
      frontier = next;
    }
    return out;
  }
}
