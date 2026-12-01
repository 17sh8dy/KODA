import { DEFAULT_POLICY_CONFIG, type PolicyConfig } from "../policy/policy.js";

/**
 * One pipeline, configured into the approaches compared in Phase 1 (docs/phase-1-results.md).
 * Each approach adds to the previous one.
 */
export interface PipelineConfig {
  readonly id: string;
  /** none: no correction; levenshtein: unit-cost edit distance; weighted: SymSpell + keyboard-weighted Damerau-Levenshtein. */
  readonly spelling: "none" | "levenshtein" | "weighted";
  /** Real-word confusion rules (were → where). */
  readonly confusionSets: boolean;
  /** Phonetic-key fallback when no edit candidate is close enough. */
  readonly phonetic: boolean;
  /** Prefer project-vocabulary words when correcting. */
  readonly projectFirst: boolean;
  readonly lemmatize: boolean;
  /** Match multi-word expressions ("speed up", "go to"). */
  readonly multiword: boolean;
  /** Clause segmentation, argument-aware scoring and multi-step plans. */
  readonly frames: boolean;
  /** Link targets to project symbols and the editor selection; generate clarification questions. */
  readonly linking: boolean;
  /** Confidence multiplier per unit of correction cost: confidence *= (1 - penalty * cost). */
  readonly correctionPenalty: number;
  /** Minimum candidate score to resolve a symbol, and minimum lead over the runner-up. */
  readonly linkThreshold: number;
  readonly linkMargin: number;
  readonly policy: PolicyConfig;
}

const A: PipelineConfig = {
  id: "A",
  spelling: "none",
  confusionSets: false,
  phonetic: false,
  projectFirst: false,
  lemmatize: false,
  multiword: false,
  frames: false,
  linking: false,
  correctionPenalty: 0.04,
  linkThreshold: 0.6,
  linkMargin: 0.15,
  policy: DEFAULT_POLICY_CONFIG,
};
const B: PipelineConfig = { ...A, id: "B", spelling: "levenshtein" };
const C: PipelineConfig = {
  ...B,
  id: "C",
  spelling: "weighted",
  confusionSets: true,
  phonetic: true,
  projectFirst: true,
  lemmatize: true,
  multiword: true,
};
const D: PipelineConfig = { ...C, id: "D", frames: true };
const E: PipelineConfig = { ...D, id: "E", linking: true };

/**
 * Approach E with thresholds calibrated on the dev set (ADR 0009, bench/suites/calibration).
 * FROZEN for the Phase 1 held-out evaluation (2026-11-30).
 */
const SHIPPED: PipelineConfig = {
  ...E,
  id: "E-calibrated",
  linkThreshold: 0.75,
  linkMargin: 0.15,
  policy: { version: "1.0.0", minConfidence: 0.85, minMargin: 0.3 },
};

export const APPROACHES: Readonly<Record<"A" | "B" | "C" | "D" | "E" | "shipped", PipelineConfig>> = { A, B, C, D, E, shipped: SHIPPED };

/** The configuration Koda ships with. */
export const DEFAULT_PIPELINE: PipelineConfig = SHIPPED;
