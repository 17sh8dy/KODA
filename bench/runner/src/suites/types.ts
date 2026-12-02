import type { Vocabulary } from "@koda/core";
import type { Dataset } from "../dataset.js";

/** Aggregate metrics only: suites never return per-example results (held-out safety, ADR 0007). */
export type Metrics = Readonly<Record<string, number | string>>;

export interface SuiteContext {
  /** Repository root (for fixture projects). */
  readonly repoRoot: string;
  /** The suite's config.json (kind-specific fields included). */
  readonly config: Readonly<Record<string, unknown>>;
  readonly train: Dataset;
  readonly evaluation: Dataset;
  readonly vocabularies: ReadonlyMap<string, Vocabulary>;
  readonly seed: number;
  /** Per-example rows for error analysis. Provided only for development data, never held-out. */
  readonly details?: (row: Readonly<Record<string, unknown>>) => void;
}

export interface SuiteResult {
  readonly metrics: Metrics;
  /** Non-deterministic measurements (latencies); recorded under `timings`. */
  readonly timings?: Readonly<Record<string, number>>;
}

export interface Suite {
  readonly kind: string;
  run(context: SuiteContext): SuiteResult;
}
