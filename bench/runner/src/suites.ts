import type { Dataset } from "./dataset.js";

/** Aggregate metrics only: suites never return per-example results (held-out safety, ADR 0007). */
export type Metrics = Readonly<Record<string, number | string>>;

export interface SuiteContext {
  readonly train: Dataset;
  readonly evaluation: Dataset;
  readonly seed: number;
}

export interface Suite {
  readonly id: string;
  run(context: SuiteContext): Metrics;
}

/**
 * Majority-class baseline: predicts the most frequent training intent for every example.
 * It exists to exercise the harness end to end and to give later approaches a floor to beat.
 */
export const smokeSuite: Suite = {
  id: "smoke",
  run({ train, evaluation }) {
    const counts = new Map<string, number>();
    for (const example of train.examples) counts.set(example.intent, (counts.get(example.intent) ?? 0) + 1);
    // Deterministic tie-break: highest count, then alphabetical label.
    const [majorityIntent] = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? [
      "none",
    ];
    const correct = evaluation.examples.filter((e) => e.intent === majorityIntent).length;
    return {
      trainExamples: train.examples.length,
      evalExamples: evaluation.examples.length,
      majorityIntent,
      accuracy: evaluation.examples.length === 0 ? 0 : correct / evaluation.examples.length,
    };
  },
};

export const SUITES: ReadonlyMap<string, Suite> = new Map([[smokeSuite.id, smokeSuite]]);
