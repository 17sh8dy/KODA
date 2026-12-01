import { lemmaCandidates } from "../lemma.js";
import type { Token } from "../text.js";
import type { Correction } from "../types.js";
import { applyConfusion } from "./confusion.js";
import { levenshtein, weightedDistance } from "./distance.js";
import { phoneticKey } from "./phonetic.js";
import { SymSpell } from "./symspell.js";

export type DictionarySource = "project" | "lexicon" | "general";

export interface SpellingOptions {
  readonly mode: "levenshtein" | "weighted";
  readonly confusionSets: boolean;
  readonly phonetic: boolean;
  /** Words from the lexicon (concept words): preferred correction targets. */
  readonly lexiconWords: Iterable<string>;
  /** General vocabulary, most common first. */
  readonly generalWords: readonly string[];
  /** Words from project identifiers; omitted to disable project-aware correction. */
  readonly projectWords?: Iterable<string>;
}

interface Entry {
  readonly source: DictionarySource;
  readonly rank: number;
}

export interface SpellingCorrector {
  /** Known in any dictionary, directly or through an inflection. */
  isKnown(word: string): boolean;
  /** Returns corrected tokens (same length) and the corrections made. Tokens in `skip` are left alone. */
  correct(tokens: readonly Token[], skip?: ReadonlySet<number>): { tokens: Token[]; corrections: Correction[] };
}

const SOURCE_ORDER: Record<DictionarySource, number> = { project: 0, lexicon: 1, general: 2 };

/** Maximum accepted correction cost by word length. */
function maxCost(length: number, mode: SpellingOptions["mode"]): number {
  if (mode === "levenshtein") return length < 3 ? 0 : length <= 4 ? 1 : 2;
  if (length <= 2) return 1;
  if (length <= 4) return 1;
  if (length <= 7) return 1.5;
  return 2;
}

export function createSpellingCorrector(options: SpellingOptions): SpellingCorrector {
  const entries = new Map<string, Entry>();
  const add = (word: string, source: DictionarySource, rank: number) => {
    const w = word.toLowerCase();
    if (!/^[a-z]+$/.test(w)) return;
    const existing = entries.get(w);
    if (!existing || SOURCE_ORDER[source] < SOURCE_ORDER[existing.source]) entries.set(w, { source, rank });
  };
  const lexiconSet = new Set([...options.lexiconWords].map((w) => w.toLowerCase()));
  for (const w of lexiconSet) add(w, "lexicon", 0);
  options.generalWords.forEach((w, i) => add(w, "general", i));
  for (const w of options.projectWords ?? []) if (w.length >= 3) add(w, "project", 0);

  const symspell = options.mode === "weighted" ? new SymSpell(2) : undefined;
  const phonetic = new Map<string, string[]>();
  for (const word of entries.keys()) {
    symspell?.add(word);
    if (options.phonetic) {
      const key = phoneticKey(word);
      phonetic.set(key, [...(phonetic.get(key) ?? []), word]);
    }
  }

  const isKnown = (word: string) => {
    const w = word.toLowerCase();
    return entries.has(w) || lemmaCandidates(w).some((c) => entries.has(c));
  };

  const rankKey = (word: string) => {
    const e = entries.get(word)!;
    return SOURCE_ORDER[e.source] * 100000 + e.rank;
  };

  function best(word: string): { to: string; cost: number; source: Correction["source"] } | undefined {
    const limit = maxCost(word.length, options.mode);
    if (limit === 0) return undefined;
    let candidates: { word: string; cost: number }[];
    if (options.mode === "levenshtein") {
      candidates = [];
      for (const w of entries.keys()) {
        if (Math.abs(w.length - word.length) > limit) continue;
        const d = levenshtein(word, w);
        if (d <= limit) candidates.push({ word: w, cost: d });
      }
    } else {
      candidates = symspell!.lookup(word, 2).map((c) => ({ word: c.word, cost: weightedDistance(word, c.word) }));
      candidates = candidates.filter((c) => c.cost <= limit);
    }
    // Very short words: only correct towards lexicon words (e.g. "fx" → "fix").
    if (word.length <= 2) candidates = candidates.filter((c) => lexiconSet.has(c.word));
    // General words are a weaker prior than lexicon/project words: short words collide easily
    // ("rate" → "date"), and long unknown words are often valid ("duration" → "education").
    candidates = candidates.filter((c) => entries.get(c.word)?.source !== "general" || c.cost <= (word.length <= 4 ? 0.6 : 1.5));
    candidates.sort((a, b) => a.cost - b.cost || rankKey(a.word) - rankKey(b.word));
    const top = candidates[0];
    if (top) {
      const source = entries.get(top.word)!.source === "project" ? "project" : "edit";
      return { to: top.word, cost: top.cost, source };
    }
    if (options.phonetic && word.length >= 4) {
      const sounds = (phonetic.get(phoneticKey(word)) ?? [])
        .map((w) => ({ word: w, cost: weightedDistance(word, w) }))
        .filter((c) => c.cost <= 3 && c.word[0] === word[0])
        .sort((a, b) => a.cost - b.cost || rankKey(a.word) - rankKey(b.word));
      if (sounds[0]) return { to: sounds[0].word, cost: 2, source: "phonetic" };
    }
    return undefined;
  }

  function correct(tokens: readonly Token[], skip: ReadonlySet<number> = new Set()) {
    const corrections: Correction[] = [];
    const out = tokens.map((t) => ({ ...t }));
    const norms = out.map((t) => t.norm);
    out.forEach((token, i) => {
      if (token.protected || token.kind !== "word" || skip.has(i)) return;
      const word = token.norm;
      if (isKnown(word)) {
        if (!options.confusionSets) return;
        const replacement = applyConfusion(norms, i);
        if (replacement) {
          out[i] = { ...token, text: replacement, norm: replacement };
          norms[i] = replacement;
          corrections.push({ from: word, to: replacement, cost: 0, source: "confusion" });
        }
        return;
      }
      const fix = best(word);
      if (!fix) return;
      out[i] = { ...token, text: fix.to, norm: fix.to };
      norms[i] = fix.to;
      corrections.push({ from: word, to: fix.to, cost: fix.cost, source: fix.source });
    });
    return { tokens: out, corrections };
  }

  return { isKnown, correct };
}
