import { createCatalogRegistry } from "../operations/catalog.js";
import type { OperationDescriptor } from "../operations/types.js";
import type { Binding, Plan } from "../plan/types.js";
import { validatePlan } from "../plan/validate.js";
import { decide } from "../policy/policy.js";
import {
  analyzeClause,
  CODE_SIGNALS,
  extractSlots,
  findNameLiteral,
  splitClauses,
  type ClauseAnalysis,
  type ExtractedSlots,
} from "./analyze.js";
import { DEFAULT_PIPELINE, type PipelineConfig } from "./config.js";
import { lemmatize } from "./lemma.js";
import { SHORTHAND } from "./lexicon/function-words.js";
import { compileLexicon, DEFAULT_LEXICON_DATA, lexiconWords, rankOperations, type LexiconData } from "./lexicon/index.js";
import { GENERAL_WORDS } from "./lexicon/words.js";
import { createSpellingCorrector } from "./spell/corrector.js";
import { normalize, splitIdentifier, tokenize, type Token } from "./text.js";
import type { Correction, EditorContext, InterpretedStep, Interpretation, SlotValue, Vocabulary } from "./types.js";

export interface InterpreterOptions {
  readonly config?: PipelineConfig;
  /** Project symbols (Phase 1: fixtures; Phase 2: extracted from code). */
  readonly vocabulary?: Vocabulary;
  /** Lexicon data; defaults to the built-in lexicon. */
  readonly lexicon?: LexiconData;
  /** Operations beyond the built-in catalog (data-only extension). */
  readonly extraOperations?: readonly OperationDescriptor[];
}

export interface Interpreter {
  readonly config: PipelineConfig;
  interpret(text: string, editor?: EditorContext): Interpretation;
}

function expandShorthand(tokens: readonly Token[]): Token[] {
  return tokens.flatMap((t) => {
    const expansion = t.kind === "word" ? SHORTHAND.get(t.norm) : undefined;
    return expansion ? expansion.map((w) => ({ text: w, norm: w, kind: "word" as const, protected: false })) : [t];
  });
}

interface Draft {
  readonly operation: string;
  readonly score: number;
  readonly margin: number;
  readonly runnerUp?: string;
  readonly analysis: ClauseAnalysis;
  readonly extracted: ExtractedSlots;
}

const sameSlot = (a: SlotValue | undefined, b: SlotValue | undefined) => JSON.stringify(a) === JSON.stringify(b);

export function createInterpreter(options: InterpreterOptions = {}): Interpreter {
  const config = options.config ?? DEFAULT_PIPELINE;
  const lexicon = compileLexicon(options.lexicon ?? DEFAULT_LEXICON_DATA);
  const registry = createCatalogRegistry(options.extraOperations);
  const signatures = new Map(lexicon.signatures.map((s) => [s.operation, s]));
  if (config.linking) throw new Error(`Pipeline ${config.id}: linking not implemented yet`);

  const conceptWords = lexiconWords(lexicon);
  const projectWords = options.vocabulary ? vocabularyWords(options.vocabulary) : undefined;
  const corrector =
    config.spelling === "none"
      ? undefined
      : createSpellingCorrector({
          mode: config.spelling,
          confusionSets: config.confusionSets,
          phonetic: config.phonetic,
          lexiconWords: conceptWords,
          generalWords: GENERAL_WORDS,
          ...(config.projectFirst && projectWords ? { projectWords } : {}),
        });
  const generalWords = new Set(GENERAL_WORDS);
  const knownWord = corrector ? (w: string) => corrector.isKnown(w) : (w: string) => generalWords.has(w);

  function interpret(text: string, editor: EditorContext = {}): Interpretation {
    void editor;
    const trace: string[] = [];
    let corrections: Correction[] = [];
    let tokens = expandShorthand(tokenize(normalize(text)));

    // Spelling (names given with "called X" are never corrected)
    if (corrector) {
      const literal = findNameLiteral(tokens);
      const result = corrector.correct(tokens, new Set(literal?.indices ?? []));
      tokens = result.tokens;
      corrections = result.corrections;
      if (corrections.length > 0) trace.push(`corrections: ${corrections.map((c) => `${c.from}→${c.to} (${c.source} ${c.cost})`).join(", ")}`);
    }
    // Lemmatization (affects lookup forms only; surface text is kept for slot values)
    if (config.lemmatize) {
      tokens = tokens.map((t) =>
        t.kind === "word" && !t.protected ? { ...t, norm: lemmatize(t.norm, (w) => lexicon.words.has(w), knownWord) } : t,
      );
    }
    trace.push(`tokens: ${tokens.map((t) => (t.kind === "word" ? t.norm : `[${t.text}]`)).join(" ")}`);

    // Clauses → ranked operations → slot text
    const clauses = config.frames ? splitClauses(tokens) : [tokens];
    const drafts: Draft[] = [];
    let unsupportedClauses = 0;
    let unknownClauses = 0;
    for (const clause of clauses) {
      const analysis = analyzeClause(clause, lexicon, config.multiword);
      const concepts = new Set((config.frames ? analysis.skeleton : analysis.hits).map((h) => h.concept));
      const ranked = rankOperations(concepts, lexicon);
      trace.push(`clause "${clause.map((t) => t.text).join(" ")}": concepts {${[...concepts].join(", ")}} → ${ranked.map((r) => `${r.operation}:${r.score}`).join(", ") || "none"}`);
      const top = ranked[0];
      if (!top) {
        const codeSignal = analysis.hits.some((h) => CODE_SIGNALS.has(h.concept)) || analysis.hasIdentifier;
        if (codeSignal) unknownClauses++;
        else unsupportedClauses++;
        continue;
      }
      if (top.operation === "unsupported") {
        unsupportedClauses++;
        continue;
      }
      const descriptor = registry.get(top.operation);
      if (!descriptor) {
        unknownClauses++;
        continue;
      }
      const runnerUp = ranked.find((r) => r.operation !== top.operation);
      const signature = signatures.get(top.operation);
      drafts.push({
        operation: top.operation,
        score: top.score,
        margin: top.score - (runnerUp?.score ?? 0),
        ...(runnerUp ? { runnerUp: runnerUp.operation } : {}),
        analysis,
        extracted: extractSlots(analysis, top.operation, signature?.ignoreTarget ? omitTarget(descriptor.inputs) : descriptor.inputs, signature),
      });
    }

    // Steps: resolve "it" against the previous step; merge repeated requests ("X is broken, fix it").
    const steps: InterpretedStep[] = [];
    for (const draft of drafts) {
      const slots: Record<string, SlotValue> = { ...draft.extracted.slots };
      const previous = steps.at(-1);
      if (previous && draft.extracted.pronounTarget) {
        if (previous.slots.target) slots.target = previous.slots.target;
        else {
          const output = Object.keys(registry.get(previous.operation)?.outputs ?? {})[0];
          if (output) slots.target = { kind: "step", step: previous.id, output };
        }
      }
      if (previous && previous.operation === draft.operation && (!slots.target || sameSlot(slots.target, previous.slots.target))) {
        steps[steps.length - 1] = { ...previous, score: Math.max(previous.score, draft.score), margin: Math.max(previous.margin, draft.margin) };
        continue;
      }
      steps.push({
        id: `s${steps.length + 1}`,
        operation: draft.operation,
        slots,
        score: draft.score,
        margin: draft.margin,
        ...(draft.runnerUp ? { runnerUp: draft.runnerUp } : {}),
      });
    }

    // Unresolved required slots
    const unresolved: string[] = [];
    for (const step of steps) {
      for (const [name, spec] of Object.entries(registry.get(step.operation)?.inputs ?? {})) {
        if (!step.slots[name] && !spec.optional) unresolved.push(`${step.id}.${name}`);
      }
    }
    if (steps.length > 0 && (unsupportedClauses > 0 || unknownClauses > 0)) unresolved.push("request");

    // Plan
    let plan: Plan | undefined;
    if (steps.length > 0 && unresolved.length === 0) {
      const candidate: Plan = {
        steps: steps.map((s) => ({ id: s.id, operation: s.operation, inputs: bindings(s.slots) })),
      };
      const validation = validatePlan(candidate, registry);
      if (validation.ok) plan = candidate;
      else {
        unresolved.push("plan");
        trace.push(`plan invalid: ${validation.errors.map((e) => e.message).join("; ")}`);
      }
    }

    // Confidence and decision
    const base = steps.length > 0 ? Math.min(...steps.map((s) => s.score)) : 0;
    const margin = steps.length > 0 ? Math.min(...steps.map((s) => s.margin)) : 0;
    const correctionFactor = corrections.reduce((f, c) => f * Math.max(0, 1 - config.correctionPenalty * c.cost), 1);
    const confidence = Math.max(0, Math.min(1, base * correctionFactor));
    const unsupported = steps.length === 0 && unknownClauses === 0 && unsupportedClauses > 0;
    const effect = steps.some((s) => registry.get(s.operation)?.effect === "write") ? "write" : "read";
    const decision = decide(
      { confidence: round(confidence), margin: round(Math.max(0, margin)), unresolvedSlots: unresolved, contradictions: [], unsupported, effect },
      config.policy,
    );
    trace.push(`confidence ${round(confidence)}, margin ${round(margin)} → ${decision.disposition}`);

    return {
      text,
      steps,
      unsupported,
      confidence: round(confidence),
      margin: round(Math.max(0, margin)),
      corrections,
      unresolved,
      ...(plan ? { plan } : {}),
      decision,
      trace,
    };
  }

  return { config, interpret };
}

/** Words making up the project's identifiers (for project-aware spelling correction). */
export function vocabularyWords(vocabulary: Vocabulary): Set<string> {
  const out = new Set<string>();
  for (const s of vocabulary.symbols) {
    for (const part of [...splitIdentifier(s.name), ...(s.container ? splitIdentifier(s.container) : [])]) out.add(part);
  }
  return out;
}

function omitTarget<T extends Record<string, unknown>>(inputs: T): T {
  const { target: _target, ...rest } = inputs;
  return rest as T;
}

function bindings(slots: Readonly<Record<string, SlotValue>>): Record<string, Binding> {
  const out: Record<string, Binding> = {};
  for (const [name, slot] of Object.entries(slots)) {
    switch (slot.kind) {
      case "text":
        out[name] = { kind: "literal", value: slot.text };
        break;
      case "symbol":
        out[name] = { kind: "literal", value: slot.resolved ?? slot.text };
        break;
      case "editor":
        out[name] = { kind: "literal", value: slot.resolved ?? `$${slot.ref}` };
        break;
      case "step":
        out[name] = { kind: "ref", step: slot.step, output: slot.output };
        break;
    }
  }
  return out;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
