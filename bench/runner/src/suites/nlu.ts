import { performance } from "node:perf_hooks";
import {
  APPROACHES,
  createInterpreter,
  type EditorContext,
  type Interpretation,
  type Interpreter,
  type PipelineConfig,
  type SlotValue,
} from "@koda/core";
import type { GoldStep, InstructionExample } from "../dataset.js";
import { hashString } from "../hash.js";
import type { ExpectedDisposition } from "../labels.js";
import { macroF1, percentile, ratio, round, wilson } from "../metrics.js";
import { applyNoise, createRng } from "../noise.js";
import type { Suite, SuiteContext } from "./types.js";

export interface NluSuiteConfig {
  readonly approach: keyof typeof APPROACHES;
  /** Ablation: fields overriding the approach's pipeline config. */
  readonly overrides?: Partial<Omit<PipelineConfig, "id" | "policy">> & { readonly policy?: PipelineConfig["policy"] };
  readonly noise?: { readonly rate: number; readonly identifiers: boolean };
}

export const isWriteOperation = (op: string) => !["find_usages", "find_definition", "explain_code", "explain_error"].includes(op);

export const DEFAULT_EXPECT = (e: InstructionExample, isWrite: (op: string) => boolean = isWriteOperation): ExpectedDisposition => {
  if (e.expect) return e.expect;
  if (e.intent === "unsupported") return "refuse";
  const ops = e.steps?.map((s) => s.operation) ?? [e.intent];
  return ops.some(isWrite) ? "preview" : "execute";
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9.$]/g, "");

/** Does a system slot satisfy a gold slot string (see docs/heldout-dataset.md conventions)? */
export function slotMatches(gold: string, slot: SlotValue | undefined, selection: string | undefined): boolean {
  if (!slot) return false;
  if (gold === "$selection") {
    return (slot.kind === "editor" && slot.ref === "selection") || (slot.kind === "symbol" && slot.resolved === selection);
  }
  if (gold === "$file") return slot.kind === "editor" && slot.ref === "file";
  const ref = /^\$(\d+)\.(\w+)$/.exec(gold);
  if (ref) return slot.kind === "step" && slot.step === `s${ref[1]}` && slot.output === ref[2];
  const value =
    slot.kind === "symbol" ? (slot.resolved ?? slot.text) : slot.kind === "text" ? slot.text : slot.kind === "editor" ? slot.resolved : undefined;
  if (!value) return false;
  if (norm(value) === norm(gold)) return true;
  // Unlinked approaches only have the user's words: accept the symbol's own name.
  return slot.kind === "symbol" && !slot.resolved && norm(gold.split(".").at(-1)!) === norm(slot.text);
}

/** Editor context the benchmark assumes for an example (no context object → something is selected). */
export function editorFor(example: InstructionExample): EditorContext {
  return example.context
    ? { ...(example.context.selection ? { selection: example.context.selection } : {}), ...(example.context.file ? { file: example.context.file } : {}) }
    : { selection: "<selection>", file: "<file>" };
}

/** Is the interpretation right (intent, and plan when the example has gold steps)? */
export function isCorrect(example: InstructionExample, result: Interpretation, selection: string | undefined): boolean {
  const predicted = result.unsupported ? "unsupported" : (result.steps[0]?.operation ?? "none");
  return predicted === example.intent && (example.steps ? planMatches(example.steps, result, selection).exact : true);
}

export function planMatches(gold: readonly GoldStep[], result: Interpretation, selection: string | undefined): { exact: boolean; slotsOk: number; slotsTotal: number } {
  let slotsOk = 0;
  let slotsTotal = 0;
  let exact = gold.length === result.steps.length;
  gold.forEach((g, i) => {
    const step = result.steps[i];
    if (!step || step.operation !== g.operation) exact = false;
    for (const [name, value] of Object.entries(g.slots ?? {})) {
      slotsTotal++;
      const ok = name === "purpose" ? step?.slots.purpose !== undefined : slotMatches(value, step?.slots[name], selection);
      if (ok) slotsOk++;
      else exact = false;
    }
  });
  return { exact, slotsOk, slotsTotal };
}

export const nluSuite: Suite = {
  kind: "nlu",
  run(context: SuiteContext) {
    const config = context.config as unknown as NluSuiteConfig;
    const base = APPROACHES[config.approach];
    if (!base) throw new Error(`Unknown approach "${config.approach}"`);
    const pipeline: PipelineConfig = { ...base, ...(config.overrides ?? {}) };

    const setupStart = performance.now();
    const interpreters = new Map<string, Interpreter>();
    const interpreterFor = (vocabularyId: string | undefined): Interpreter => {
      const key = vocabularyId ?? "";
      let interpreter = interpreters.get(key);
      if (!interpreter) {
        const vocabulary = vocabularyId ? context.vocabularies.get(vocabularyId) : undefined;
        if (vocabularyId && !vocabulary) throw new Error(`Unknown vocabulary "${vocabularyId}"`);
        interpreter = createInterpreter({ config: pipeline, ...(vocabulary ? { vocabulary } : {}) });
        interpreters.set(key, interpreter);
      }
      return interpreter;
    };
    interpreterFor(undefined);
    const setupMs = performance.now() - setupStart;

    const isWrite = isWriteOperation;
    const latencies: number[] = [];
    const pairs: { gold: string; predicted: string }[] = [];
    const c = {
      n: 0, intentOk: 0, planN: 0, planExact: 0, slotsOk: 0, slotsTotal: 0, dispositionOk: 0, answered: 0, answeredCorrect: 0,
      confidentWrong: 0, clarified: 0, shouldAct: 0, unnecessaryClarification: 0, unsupportedN: 0, unsupportedRefused: 0,
      missN: 0, missOk: 0, cleanN: 0, cleanOk: 0, multiN: 0, multiExact: 0, writeExecuted: 0,
    };

    for (const example of context.evaluation.examples) {
      const vocabularyId = example.context?.vocabulary;
      const interpreter = interpreterFor(vocabularyId);
      const editor = editorFor(example);
      const text = config.noise
        ? applyNoise(example.text, config.noise, createRng(context.seed ^ hashString(example.id))).text
        : example.text;

      const t0 = performance.now();
      const result = interpreter.interpret(text, editor);
      latencies.push(performance.now() - t0);

      const predicted = result.unsupported ? "unsupported" : (result.steps[0]?.operation ?? "none");
      const expected = DEFAULT_EXPECT(example, isWrite);
      const intentOk = predicted === example.intent;
      const plan = example.steps ? planMatches(example.steps, result, editor.selection) : undefined;
      const correct = intentOk && (plan ? plan.exact : true);
      const disposition = result.decision.disposition;
      const answered = disposition === "execute" || disposition === "preview";
      const confidentWrong = answered && (expected === "clarify" || expected === "refuse" || !correct);
      const misspelled = (example.tags ?? []).includes("misspelled");

      c.n++;
      pairs.push({ gold: example.intent, predicted });
      if (intentOk) c.intentOk++;
      if (plan) {
        c.planN++;
        if (plan.exact) c.planExact++;
        c.slotsOk += plan.slotsOk;
        c.slotsTotal += plan.slotsTotal;
        if (example.steps!.length > 1) {
          c.multiN++;
          if (plan.exact) c.multiExact++;
        }
      }
      if (disposition === expected) c.dispositionOk++;
      if (answered) {
        c.answered++;
        if (correct && expected !== "clarify" && expected !== "refuse") c.answeredCorrect++;
      }
      if (confidentWrong) c.confidentWrong++;
      if (disposition === "clarify") c.clarified++;
      if (expected === "execute" || expected === "preview") {
        c.shouldAct++;
        if (disposition === "clarify" && correct) c.unnecessaryClarification++;
      }
      if (example.intent === "unsupported") {
        c.unsupportedN++;
        if (disposition === "refuse") c.unsupportedRefused++;
      }
      if (misspelled) {
        c.missN++;
        if (intentOk) c.missOk++;
      } else {
        c.cleanN++;
        if (intentOk) c.cleanOk++;
      }
      if (disposition === "execute" && result.steps.some((s) => isWrite(s.operation))) c.writeExecuted++;

      context.details?.({
        id: example.id,
        text,
        gold: example.intent,
        predicted,
        expected,
        disposition,
        correct,
        confidentWrong,
        confidence: result.confidence,
        margin: result.margin,
        steps: result.steps.map((s) => ({ op: s.operation, slots: s.slots })),
        goldSteps: example.steps,
        unresolved: result.unresolved,
        corrections: result.corrections,
        trace: result.trace,
      });
    }

    const intentCI = wilson(c.intentOk, c.n);
    const cwCI = wilson(c.confidentWrong, c.answered);
    return {
      metrics: {
        pipeline: pipeline.id,
        examples: c.n,
        intentAccuracy: ratio(c.intentOk, c.n),
        intentAccuracyLow: intentCI.low,
        intentAccuracyHigh: intentCI.high,
        intentMacroF1: macroF1(pairs),
        cleanIntentAccuracy: ratio(c.cleanOk, c.cleanN),
        misspelledIntentAccuracy: ratio(c.missOk, c.missN),
        misspelledExamples: c.missN,
        planExactMatch: ratio(c.planExact, c.planN),
        multiStepExactMatch: ratio(c.multiExact, c.multiN),
        slotAccuracy: ratio(c.slotsOk, c.slotsTotal),
        dispositionAccuracy: ratio(c.dispositionOk, c.n),
        coverage: ratio(c.answered, c.n),
        selectiveAccuracy: ratio(c.answeredCorrect, c.answered),
        confidentWrongRate: ratio(c.confidentWrong, c.answered),
        confidentWrongRateLow: cwCI.low,
        confidentWrongRateHigh: cwCI.high,
        confidentWrongOfAll: ratio(c.confidentWrong, c.n),
        clarificationRate: ratio(c.clarified, c.n),
        unnecessaryClarificationRate: ratio(c.unnecessaryClarification, c.shouldAct),
        unsupportedRefusalRate: ratio(c.unsupportedRefused, c.unsupportedN),
        writeExecuted: c.writeExecuted,
      },
      timings: {
        setupMs: round(setupMs, 3),
        perInstructionP50Ms: round(percentile(latencies, 50), 3),
        perInstructionP95Ms: round(percentile(latencies, 95), 3),
        perInstructionMaxMs: round(Math.max(0, ...latencies), 3),
      },
    };
  },
};
