import type { Token } from "../text.js";
import { CONCEPTS, type ConceptDefinition } from "./concepts.js";
import { SIGNATURES, type OperationSignature } from "./signatures.js";

export interface CompiledLexicon {
  /** word (lemma) → concept ids */
  readonly words: ReadonlyMap<string, readonly string[]>;
  /** multi-word expressions, longest first */
  readonly phrases: readonly { readonly words: readonly string[]; readonly concept: string }[];
  /** concept → its ancestors (nearest first) */
  readonly ancestors: ReadonlyMap<string, readonly string[]>;
  readonly signatures: readonly OperationSignature[];
}

export interface LexiconData {
  readonly concepts: readonly ConceptDefinition[];
  readonly signatures: readonly OperationSignature[];
}

export const DEFAULT_LEXICON_DATA: LexiconData = { concepts: CONCEPTS, signatures: SIGNATURES };

/** Merges extension data (e.g. a new operation's concepts and signature) into the base lexicon. */
export function extendLexicon(base: LexiconData, extra: Partial<LexiconData>): LexiconData {
  return {
    concepts: [...base.concepts, ...(extra.concepts ?? [])],
    signatures: [...base.signatures, ...(extra.signatures ?? [])],
  };
}

export function compileLexicon(data: LexiconData = DEFAULT_LEXICON_DATA): CompiledLexicon {
  const words = new Map<string, string[]>();
  const phrases: { words: string[]; concept: string }[] = [];
  const parents = new Map<string, string>();
  for (const concept of data.concepts) {
    if (concept.parent) parents.set(concept.id, concept.parent);
    for (const word of concept.words) words.set(word, [...(words.get(word) ?? []), concept.id]);
    for (const phrase of concept.phrases ?? []) phrases.push({ words: phrase.split(" "), concept: concept.id });
  }
  phrases.sort((a, b) => b.words.length - a.words.length);
  const ancestors = new Map<string, string[]>();
  for (const concept of data.concepts) {
    const chain: string[] = [];
    for (let p = parents.get(concept.id); p; p = parents.get(p)) chain.push(p);
    ancestors.set(concept.id, chain);
  }
  return { words, phrases, ancestors, signatures: data.signatures };
}

/** Concept words of a lexicon data set (for tools such as the spelling benchmark). */
export function lexiconWordsFor(data: LexiconData = DEFAULT_LEXICON_DATA): Set<string> {
  return lexiconWords(compileLexicon(data));
}

/** All words and phrase words the lexicon knows (for the spelling dictionary). */
export function lexiconWords(lexicon: CompiledLexicon): Set<string> {
  const out = new Set(lexicon.words.keys());
  for (const p of lexicon.phrases) for (const w of p.words) out.add(w);
  return out;
}

export interface ConceptHit {
  readonly concept: string;
  /** Token range [start, end) within the clause. */
  readonly start: number;
  readonly end: number;
}

/**
 * Finds concepts in tokens (by `norm`). Multi-word expressions are matched first (longest first)
 * and consume their tokens. Ancestor concepts are added for every hit. Tokens flagged in `skip`
 * (e.g. a name literal) are ignored.
 */
export function matchConcepts(
  tokens: readonly Token[],
  lexicon: CompiledLexicon,
  options: { readonly multiword: boolean; readonly skip?: ReadonlySet<number> },
): ConceptHit[] {
  const hits: ConceptHit[] = [];
  const used = new Set<number>(options.skip ?? []);
  const add = (concept: string, start: number, end: number) => {
    hits.push({ concept, start, end });
    for (const a of lexicon.ancestors.get(concept) ?? []) hits.push({ concept: a, start, end });
  };
  if (options.multiword) {
    for (const phrase of lexicon.phrases) {
      for (let i = 0; i + phrase.words.length <= tokens.length; i++) {
        let ok = true;
        for (let j = 0; j < phrase.words.length; j++) {
          if (used.has(i + j) || tokens[i + j]!.norm !== phrase.words[j]) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        add(phrase.concept, i, i + phrase.words.length);
        for (let j = 0; j < phrase.words.length; j++) used.add(i + j);
      }
    }
  }
  tokens.forEach((token, i) => {
    if (used.has(i) || token.kind === "identifier" || token.kind === "code") return;
    for (const concept of lexicon.words.get(token.norm) ?? []) add(concept, i, i + 1);
  });
  return hits.sort((a, b) => a.start - b.start);
}

export interface RankedOperation {
  readonly operation: string;
  readonly score: number;
}

/** Scores every signature against a set of concepts; best first (ties keep signature order). */
export function rankOperations(concepts: ReadonlySet<string>, lexicon: CompiledLexicon): RankedOperation[] {
  const ranked: RankedOperation[] = [];
  for (const signature of lexicon.signatures) {
    let best = 0;
    for (const p of signature.patterns) {
      if (p.weight <= best) continue;
      if (p.all.every((c) => concepts.has(c)) && !(p.none ?? []).some((c) => concepts.has(c))) best = p.weight;
    }
    if (best > 0) ranked.push({ operation: signature.operation, score: best });
  }
  return ranked.sort((a, b) => b.score - a.score);
}
