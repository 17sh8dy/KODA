/**
 * Clause analysis: splits instructions into clauses, finds the parts of a clause that carry the
 * request (skeleton) versus its arguments (targets, purpose), and extracts slot text.
 * Rule-based and deliberately shallow — no grammar, no parser.
 */
import type { SlotValue } from "./types.js";
import type { CompiledLexicon, ConceptHit } from "./lexicon/index.js";
import { matchConcepts } from "./lexicon/index.js";
import type { OperationSignature } from "./lexicon/signatures.js";
import {
  ADJECTIVES,
  AUX,
  CLAUSE_VERBS,
  COORDINATORS,
  DETERMINERS,
  EDITOR_REFS,
  FILLERS,
  KIND_WORDS,
  PREPOSITIONS,
  PRONOUNS,
  QUESTION_WORDS,
  RELATIVE_MARKERS,
} from "./lexicon/function-words.js";
import type { Token } from "./text.js";

const KIND_CONCEPTS = new Set(["CODE_UNIT", "FUNCTION", "METHOD", "CLASS", "INTERFACE", "ENUM", "FIELD", "FILE", "CODE"]);
/** Concepts that describe the request itself (as opposed to the things it is about). */
const isRequestConcept = (c: string) => !KIND_CONCEPTS.has(c) && c !== "FEATURE" && c !== "QUESTION";

/** Concepts that show a request is about code even when no operation matched. */
export const CODE_SIGNALS = new Set([
  "FUNCTION", "METHOD", "CLASS", "FIELD", "FILE", "CODE", "FEATURE", "ERROR", "FIX", "RENAME", "OPTIMIZE", "IMPROVE",
  "CHANGE", "TEST", "USE", "DEFINE", "GOTO", "EXPLAIN",
]);

const isStop = (t: Token) =>
  t.kind === "punct" ||
  DETERMINERS.has(t.norm) ||
  PRONOUNS.has(t.norm) ||
  AUX.has(t.norm) ||
  PREPOSITIONS.has(t.norm) ||
  FILLERS.has(t.norm) ||
  QUESTION_WORDS.has(t.norm) ||
  COORDINATORS.has(t.norm) ||
  RELATIVE_MARKERS.has(t.norm);

const isNamey = (t: Token | undefined) => t !== undefined && (t.kind === "identifier" || t.kind === "code");

/** Marks "called X" / "named X": returns the name and the token indices it occupies. */
export function findNameLiteral(tokens: readonly Token[]): { value: string; indices: number[] } | undefined {
  for (let i = 0; i + 1 < tokens.length; i++) {
    const w = tokens[i]!.text.toLowerCase();
    const next = tokens[i + 1]!;
    if ((w === "called" || w === "named") && next.kind !== "punct" && !DETERMINERS.has(next.norm)) {
      return { value: next.text, indices: [i, i + 1] };
    }
  }
  return undefined;
}

/**
 * Splits at "and"/"then"/"also"/";"/", then" when the next word starts a new request
 * ("... and then find its usages"), but not inside noun phrases ("min and max").
 */
export function splitClauses(tokens: readonly Token[]): Token[][] {
  const clauses: Token[][] = [];
  let current: Token[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    const boundary = COORDINATORS.has(t.norm) || t.norm === ";" || t.norm === ",";
    if (boundary && current.length > 0) {
      let j = i + 1;
      while (j < tokens.length && (COORDINATORS.has(tokens[j]!.norm) || FILLERS.has(tokens[j]!.norm) || tokens[j]!.norm === ",")) j++;
      const next = tokens[j];
      if (next && next.kind === "word" && CLAUSE_VERBS.has(next.norm)) {
        clauses.push(current);
        current = [];
        i = j - 1;
        continue;
      }
    }
    current.push(t);
  }
  if (current.length > 0) clauses.push(current);
  return clauses;
}

export interface ClauseAnalysis {
  readonly tokens: readonly Token[];
  readonly hits: readonly ConceptHit[];
  /** Hits outside argument spans (target phrases, purpose clauses). */
  readonly skeleton: readonly ConceptHit[];
  /** Indices of kind nouns used as references to existing code ("this function"). */
  readonly references: ReadonlySet<number>;
  readonly nameLiteral?: { readonly value: string; readonly indices: readonly number[] };
  /** Index where a relative/purpose clause starts ("that ...", "to <verb> ...", "for <-ing> ..."). */
  readonly purposeStart?: number;
  /** "selection" for this/it/here; "file" for "this file". */
  readonly editorRef?: "selection" | "file";
  /** "it"/"its"/"them" — may refer to a previous step. */
  readonly pronoun: boolean;
  readonly hasIdentifier: boolean;
}

export function analyzeClause(tokens: readonly Token[], lexicon: CompiledLexicon, multiword: boolean): ClauseAnalysis {
  const nameLiteral = findNameLiteral(tokens);
  const hits = matchConcepts(tokens, lexicon, { multiword, ...(nameLiteral ? { skip: new Set(nameLiteral.indices) } : {}) });
  tokens.forEach((t, i) => {
    if (isNamey(t) && !nameLiteral?.indices.includes(i)) hits.push({ concept: "IDENT", start: i, end: i + 1 });
  });
  hits.sort((a, b) => a.start - b.start);
  const kindAt = (i: number) => hits.some((h) => h.start <= i && i < h.end && KIND_CONCEPTS.has(h.concept));
  // "this function" / "this class" refers to existing code: an argument, never the thing to create.
  const references = new Set<number>();
  tokens.forEach((t, i) => {
    if (t.norm === "this" && i + 1 < tokens.length && kindAt(i + 1)) references.add(i + 1);
  });

  // Purpose/relative clause: after the first kind noun.
  const firstKind = tokens.findIndex((_, i) => kindAt(i) && !references.has(i));
  let purposeStart: number | undefined;
  if (firstKind >= 0) {
    for (let j = firstKind + 1; j < tokens.length; j++) {
      const t = tokens[j]!;
      const next = tokens[j + 1];
      if (RELATIVE_MARKERS.has(t.norm)) {
        purposeStart = j;
        break;
      }
      if (t.norm === "to" && next && next.kind === "word" && !isStop(next) && !EDITOR_REFS.has(next.norm)) {
        purposeStart = j;
        break;
      }
      // Gerunds are checked on the surface form ("deleting"), not the lemma ("delete").
      if (t.norm === "for" && next && next.kind === "word" && /ing$/i.test(next.text)) {
        purposeStart = j;
        break;
      }
    }
  }

  // Argument spans: prepositional phrases ending in a kind noun, identifier or editor reference.
  const excluded = new Array<boolean>(tokens.length).fill(false);
  if (purposeStart !== undefined) for (let j = purposeStart; j < tokens.length; j++) excluded[j] = true;
  for (const r of references) excluded[r] = excluded[r - 1] = true;
  tokens.forEach((t, p) => {
    if (!PREPOSITIONS.has(t.norm)) return;
    for (let q = p + 1; q < Math.min(tokens.length, p + 6); q++) {
      const u = tokens[q]!;
      if (u.kind === "punct" || COORDINATORS.has(u.norm) || RELATIVE_MARKERS.has(u.norm) || PREPOSITIONS.has(u.norm)) return;
      if (isNamey(u) || kindAt(q) || EDITOR_REFS.has(u.norm)) {
        for (let j = p; j <= q; j++) excluded[j] = true;
        return;
      }
    }
  });
  const skeleton = hits.filter((h) => !excluded[h.start]);

  const norms = tokens.map((t) => t.norm);
  const fileRef = norms.some((n, i) => (n === "this" || n === "current") && norms[i + 1] === "file");
  const editorRef = fileRef ? "file" : norms.some((n) => EDITOR_REFS.has(n)) ? "selection" : undefined;

  return {
    tokens,
    hits,
    skeleton,
    references,
    ...(nameLiteral ? { nameLiteral } : {}),
    ...(purposeStart !== undefined ? { purposeStart } : {}),
    ...(editorRef ? { editorRef } : {}),
    pronoun: norms.some((n) => n === "it" || n === "its" || n === "them"),
    hasIdentifier: tokens.some(isNamey),
  };
}

/** Slot text extracted for one operation (symbol slots are unlinked text here). */
export interface ExtractedSlots {
  readonly slots: Record<string, SlotValue>;
  /** Content words available for linking the target, and kind hints found next to them. */
  readonly targetWords: readonly Token[];
  readonly kindHints: readonly string[];
  /** The target was expressed only by a pronoun ("it") that may refer to an earlier step. */
  readonly pronounTarget: boolean;
}

const joinText = (tokens: readonly Token[]) => tokens.map((t) => t.text).join(" ").trim();

export function extractSlots(
  analysis: ClauseAnalysis,
  operation: string,
  inputs: Readonly<Record<string, { readonly type: string; readonly optional?: boolean }>>,
  signature: OperationSignature | undefined,
): ExtractedSlots {
  const { tokens, hits } = analysis;
  const slots: Record<string, SlotValue> = {};
  const used = new Set<number>(analysis.nameLiteral?.indices ?? []);
  const conceptsAt = (i: number) => hits.filter((h) => h.start <= i && i < h.end).map((h) => h.concept);
  const isRequestWord = (i: number) => conceptsAt(i).some(isRequestConcept);

  // name
  if ("name" in inputs) {
    let name = analysis.nameLiteral?.value;
    const kind = signature?.objectKind;
    const k = kind ? tokens.findIndex((_, i) => conceptsAt(i).includes(kind) && !analysis.references.has(i)) : -1;
    if (!name && k >= 0) {
      const after = tokens[k + 1];
      const before = tokens[k - 1];
      if (isNamey(after)) {
        name = after!.text;
        used.add(k + 1);
      } else if (isNamey(before)) {
        name = before!.text;
        used.add(k - 1);
      } else if (
        before &&
        before.kind === "word" &&
        !isStop(before) &&
        !EDITOR_REFS.has(before.norm) &&
        !ADJECTIVES.has(before.norm) &&
        !KIND_WORDS.has(before.norm) &&
        conceptsAt(k - 1).length === 0
      ) {
        name = before.text;
        used.add(k - 1);
      } else if (kind === "FIELD" && after?.norm === "for" && tokens[k + 2]?.kind === "word" && !isStop(tokens[k + 2]!)) {
        name = tokens[k + 2]!.text;
        used.add(k + 2);
      }
    }
    if (name) slots.name = { kind: "text", text: name };
  }

  // newName (rename)
  if ("newName" in inputs) {
    let idx = -1;
    tokens.forEach((t, i) => {
      if ((t.norm === "to" || t.norm === "as" || t.norm === "into") && i + 1 < tokens.length) idx = i;
    });
    let at = idx >= 0 ? idx + 1 : -1;
    while (at >= 0 && at < tokens.length && DETERMINERS.has(tokens[at]!.norm)) at++;
    if (at < 0 || at >= tokens.length || isStop(tokens[at]!)) {
      const instead = tokens.findIndex((t) => t.norm === "instead");
      at = instead > 0 && isNamey(tokens[instead - 1]) ? instead - 1 : -1;
    }
    if (at >= 0 && at < tokens.length) {
      slots.newName = { kind: "text", text: tokens[at]!.text };
      used.add(at);
      if (idx >= 0) used.add(idx);
    }
  }

  // purpose
  const purposeStart = analysis.purposeStart;
  if ("purpose" in inputs) {
    let text = "";
    if (operation === "add_feature") {
      const verb = hits.find((h) => h.concept === "CREATE" || h.concept === "IMPLEMENT");
      text = joinText(tokens.slice(verb ? verb.end : 0).filter((t) => t.kind !== "punct" && !FILLERS.has(t.norm)));
    } else if (purposeStart !== undefined) {
      text = joinText(tokens.slice(purposeStart + 1));
    } else if (!("target" in inputs)) {
      const k = tokens.findIndex((_, i) => conceptsAt(i).some((c) => KIND_CONCEPTS.has(c)));
      const f = k >= 0 ? tokens.findIndex((t, i) => i > k && t.norm === "for") : -1;
      if (f >= 0) text = joinText(tokens.slice(f + 1));
    }
    if (text) slots.purpose = { kind: "text", text };
  }

  // target words: content tokens outside the purpose clause
  const kindHints: string[] = [];
  const candidates = (from: number, to: number) => {
    const out: Token[] = [];
    for (let i = from; i < to; i++) {
      const t = tokens[i]!;
      if (used.has(i) || t.kind === "punct" || t.kind === "number") continue;
      if (KIND_WORDS.has(t.norm)) {
        kindHints.push(...(KIND_WORDS.get(t.norm) ?? []));
        continue;
      }
      if (isStop(t) || EDITOR_REFS.has(t.norm) || ADJECTIVES.has(t.norm)) continue;
      if (t.kind === "word" && isRequestWord(i)) continue;
      if (t.kind === "word" && conceptsAt(i).some((c) => KIND_CONCEPTS.has(c))) continue;
      out.push(t);
    }
    return out;
  };
  let targetWords: Token[] = [];
  let pronounTarget = false;
  if ("target" in inputs) {
    const end = purposeStart ?? tokens.length;
    targetWords = candidates(0, end);
    if (targetWords.length === 0 && purposeStart !== undefined) {
      targetWords = candidates(purposeStart, tokens.length).filter(isNamey);
    }
    if (targetWords.length > 0) {
      const identifiers = targetWords.filter(isNamey);
      const text = identifiers.length === 1 ? identifiers[0]!.text : joinText(targetWords);
      slots.target = { kind: "symbol", text, candidates: [] };
    } else if (analysis.editorRef) {
      pronounTarget = analysis.pronoun && analysis.editorRef === "selection";
      slots.target = { kind: "editor", ref: analysis.editorRef };
    }
  }
  return { slots, targetWords, kindHints, pronounTarget };
}
