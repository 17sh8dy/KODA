/**
 * Links the words a user used for a target ("the player controlls", "plyerSpeed", "Enemy.update")
 * to project symbols. Deterministic scoring over identifier parts; ambiguity is reported, never
 * resolved by guessing.
 */
import { osaDistance } from "./spell/distance.js";
import { splitIdentifier, stem, type Token } from "./text.js";
import type { SymbolCandidate, SymbolKind, Vocabulary } from "./types.js";

interface IndexedSymbol {
  readonly qualified: string;
  readonly qualifiedLower: string;
  readonly nameLower: string;
  readonly kind: SymbolKind;
  readonly nameParts: readonly string[];
  readonly containerParts: readonly string[];
}

export interface LinkResult {
  readonly candidates: readonly SymbolCandidate[];
  readonly resolved?: string;
}

export interface Linker {
  link(words: readonly Token[], kindHints: readonly string[], allowedKinds?: readonly string[]): LinkResult;
  /** True when a word refers to something in the project (used to tell code requests from chit-chat). */
  mentions(word: string): boolean;
}

const isIdentifier = (t: Token) => t.kind === "identifier" || t.kind === "code";

/** Similarity of a user word and an identifier part (both stemmed). */
function partMatch(word: string, part: string): number {
  if (word === part) return 1;
  const longest = Math.max(word.length, part.length);
  if (longest >= 4) {
    const d = osaDistance(word, part);
    if (d <= 1 || (longest >= 7 && d <= 2)) return 0.8;
  }
  const [short, long] = word.length <= part.length ? [word, part] : [part, word];
  if (short.length >= 4 && long.startsWith(short)) return 0.6;
  return 0;
}

const best = (word: string, parts: readonly string[]) => parts.reduce((m, p) => Math.max(m, partMatch(word, p)), 0);
const mean = (xs: readonly number[]) => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);

export function createLinker(vocabulary: Vocabulary, options: { readonly threshold: number; readonly margin: number }): Linker {
  const symbols: IndexedSymbol[] = vocabulary.symbols.map((s) => {
    const qualified = s.container ? `${s.container}.${s.name}` : s.name;
    return {
      qualified,
      qualifiedLower: qualified.toLowerCase(),
      nameLower: s.name.toLowerCase(),
      kind: s.kind,
      nameParts: splitIdentifier(s.name).map(stem),
      containerParts: s.container ? splitIdentifier(s.container).map(stem) : [],
    };
  });
  const allParts = new Set(symbols.flatMap((s) => [...s.nameParts, ...s.containerParts]));

  /**
   * Bag-of-parts score: how well the words cover the symbol's name, and the symbol explains the words.
   * For members, words matching the container are consumed first, so "event emitter" names the
   * EventEmitter class rather than its `emit` method.
   */
  function partsScore(bag: readonly string[], s: IndexedSymbol): number {
    const remaining = [...bag];
    let containerMatched = s.containerParts.length > 0;
    for (const part of s.containerParts) {
      const i = remaining.findIndex((w) => partMatch(w, part) === 1);
      if (i >= 0) remaining.splice(i, 1);
      else containerMatched = false;
    }
    const nameRecall = mean(s.nameParts.map((p) => best(p, remaining)));
    const precision = mean(bag.map((w) => best(w, [...s.nameParts, ...s.containerParts])));
    return 0.55 * nameRecall + 0.35 * precision + (containerMatched ? 0.1 : 0);
  }

  function link(words: readonly Token[], kindHints: readonly string[], allowedKinds?: readonly string[]): LinkResult {
    if (words.length === 0) return { candidates: [] };
    const single = words.length === 1 && isIdentifier(words[0]!) ? words[0]!.text.toLowerCase() : undefined;
    const bag = words.flatMap((t) => (isIdentifier(t) ? splitIdentifier(t.text) : [t.norm])).map(stem);
    const scored: SymbolCandidate[] = [];
    for (const s of symbols) {
      if (allowedKinds && !allowedKinds.includes(s.kind)) continue;
      let score: number;
      if (single !== undefined) {
        // One identifier: match it as a whole first; parts only as a weaker fallback.
        if (single === s.qualifiedLower || single === s.nameLower) score = 1;
        else if (Math.max(single.length, s.nameLower.length) >= 5 && osaDistance(single, s.nameLower) <= (single.length >= 6 ? 2 : 1)) score = 0.9;
        else score = 0.8 * partsScore(bag, s);
      } else {
        score = partsScore(bag, s);
      }
      if (kindHints.length > 0) score += kindHints.includes(s.kind) ? 0.05 : -0.15;
      if (score >= 0.45) scored.push({ qualifiedName: s.qualified, kind: s.kind, score: Math.round(score * 1000) / 1000 });
    }
    scored.sort((a, b) => b.score - a.score || (a.qualifiedName < b.qualifiedName ? -1 : 1));
    // A name typed exactly, case included, beats names that only match when case is ignored
    // (`Player` the type, not `player` the variable). Several exact matches stay ambiguous.
    const typed = words.length === 1 ? words[0]!.text : undefined;
    const exact = scored.filter(
      (c) =>
        (c.qualifiedName === typed || c.qualifiedName.slice(c.qualifiedName.lastIndexOf(".") + 1) === typed) &&
        (kindHints.length === 0 || kindHints.includes(c.kind)),
    );
    if (exact.length === 1) scored.sort((a, b) => Number(b === exact[0]) - Number(a === exact[0]));

    const [top, second] = scored;
    const clear = exact.length === 1 || !second || (top !== undefined && top.score - second.score >= options.margin);
    const resolved = top && top.score >= options.threshold && clear ? top.qualifiedName : undefined;
    return { candidates: scored.slice(0, 5), ...(resolved ? { resolved } : {}) };
  }

  return { link, mentions: (word) => allParts.has(stem(word)) };
}
