import { APPROACHES, CATALOG, createInterpreter, decide, type Interpreter, type PipelineConfig } from "@koda/core";
import { ratio } from "../metrics.js";
import { DEFAULT_EXPECT, editorFor, isCorrect } from "./nlu.js";
import type { Suite, SuiteContext } from "./types.js";

/**
 * Deterministic grid search (ADR 0009) over policy and linking thresholds, on development data
 * only. Among settings with confident-but-wrong ≤ `maxConfidentWrong`, choose the STRICTEST one
 * whose coverage is within `coverageTolerance` of the best feasible coverage (safety first:
 * small coverage gains on a small dev set are weak evidence for loosening thresholds).
 * Strictness is lexicographic: minConfidence, then minMargin, linkThreshold, linkMargin.
 */
export interface CalibrationConfig {
  readonly approach: keyof typeof APPROACHES;
  readonly maxConfidentWrong: number;
  readonly coverageTolerance: number;
  readonly minConfidence: readonly number[];
  readonly minMargin: readonly number[];
  readonly linkThreshold: readonly number[];
  readonly linkMargin: readonly number[];
}

interface Outcome {
  readonly correct: boolean;
  readonly expected: string;
  readonly confidence: number;
  readonly margin: number;
  readonly unresolved: readonly string[];
  readonly unsupported: boolean;
  readonly effect: "read" | "write";
}

export const calibrationSuite: Suite = {
  kind: "calibration",
  run(context: SuiteContext) {
    const config = context.config as unknown as CalibrationConfig;
    const base = APPROACHES[config.approach];
    const writes = new Set(CATALOG.filter((op) => op.effect === "write").map((op) => op.id));

    const evaluate = (pipeline: PipelineConfig): Outcome[] => {
      const interpreters = new Map<string, Interpreter>();
      return context.evaluation.examples.map((example) => {
        const id = example.context?.vocabulary ?? "";
        let interpreter = interpreters.get(id);
        if (!interpreter) {
          const vocabulary = id ? context.vocabularies.get(id) : undefined;
          interpreter = createInterpreter({ config: pipeline, ...(vocabulary ? { vocabulary } : {}) });
          interpreters.set(id, interpreter);
        }
        const editor = editorFor(example);
        const r = interpreter.interpret(example.text, editor);
        return {
          correct: isCorrect(example, r, editor.selection),
          expected: DEFAULT_EXPECT(example),
          confidence: r.confidence,
          margin: r.margin,
          unresolved: r.unresolved,
          unsupported: r.unsupported,
          effect: r.steps.some((s) => writes.has(s.operation)) ? "write" : "read",
        };
      });
    };

    type Point = { minConfidence: number; minMargin: number; linkThreshold: number; linkMargin: number; coverage: number; cw: number };
    const points: Point[] = [];
    for (const linkThreshold of config.linkThreshold) {
      for (const linkMargin of config.linkMargin) {
        const outcomes = evaluate({ ...base, linkThreshold, linkMargin });
        for (const minConfidence of config.minConfidence) {
          for (const minMargin of config.minMargin) {
            const policy = { version: "grid", minConfidence, minMargin };
            let answered = 0;
            let wrong = 0;
            for (const o of outcomes) {
              const d = decide(
                { confidence: o.confidence, margin: o.margin, unresolvedSlots: o.unresolved, contradictions: [], unsupported: o.unsupported, effect: o.effect },
                policy,
              ).disposition;
              if (d === "execute" || d === "preview") {
                answered++;
                if (!o.correct || o.expected === "clarify" || o.expected === "refuse") wrong++;
              }
            }
            const n = outcomes.length;
            points.push({ minConfidence, minMargin, linkThreshold, linkMargin, coverage: ratio(answered, n), cw: ratio(wrong, answered) });
          }
        }
      }
    }

    const feasible = points.filter((p) => p.cw <= config.maxConfidentWrong);
    const bestCoverage = Math.max(0, ...feasible.map((p) => p.coverage));
    const acceptable = feasible.filter((p) => p.coverage >= bestCoverage - config.coverageTolerance - 1e-9);
    const stricter = (a: Point, b: Point) =>
      b.minConfidence - a.minConfidence ||
      b.minMargin - a.minMargin ||
      b.linkThreshold - a.linkThreshold ||
      b.linkMargin - a.linkMargin;
    const chosen = [...acceptable].sort(stricter)[0];

    // Risk–coverage curve over minConfidence at the chosen margin/link settings.
    const curve: Record<string, string> = {};
    if (chosen) {
      for (const p of points) {
        if (p.minMargin === chosen.minMargin && p.linkThreshold === chosen.linkThreshold && p.linkMargin === chosen.linkMargin) {
          curve[`curve.minConfidence=${p.minConfidence.toFixed(2)}`] = `coverage ${p.coverage} cw ${p.cw}`;
        }
      }
    }
    return {
      metrics: {
        gridPoints: points.length,
        feasiblePoints: feasible.length,
        bestFeasibleCoverage: bestCoverage,
        chosenMinConfidence: chosen?.minConfidence ?? "none",
        chosenMinMargin: chosen?.minMargin ?? "none",
        chosenLinkThreshold: chosen?.linkThreshold ?? "none",
        chosenLinkMargin: chosen?.linkMargin ?? "none",
        chosenCoverage: chosen?.coverage ?? 0,
        chosenConfidentWrongRate: chosen?.cw ?? 0,
        ...curve,
      },
    };
  },
};
