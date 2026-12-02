import { calibrationSuite } from "./suites/calibration.js";
import { naiveBayesSuite } from "./suites/naive-bayes.js";
import { errorExplanationsSuite, modelSymbolsSuite, navigationSuite, scaleSuite } from "./suites/project.js";
import { nluSuite } from "./suites/nlu.js";
import { spellingSuite } from "./suites/spelling.js";
import type { Suite } from "./suites/types.js";

export type { Metrics, Suite, SuiteContext, SuiteResult } from "./suites/types.js";

/**
 * Majority-class baseline: predicts the most frequent training intent for every example.
 * It exists to exercise the harness end to end and to give later approaches a floor to beat.
 */
export const smokeSuite: Suite = {
  kind: "smoke",
  run({ train, evaluation }) {
    const counts = new Map<string, number>();
    for (const example of train.examples) counts.set(example.intent, (counts.get(example.intent) ?? 0) + 1);
    // Deterministic tie-break: highest count, then alphabetical label.
    const [majorityIntent] = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? ["none"];
    const correct = evaluation.examples.filter((e) => e.intent === majorityIntent).length;
    return {
      metrics: {
        trainExamples: train.examples.length,
        evalExamples: evaluation.examples.length,
        majorityIntent,
        accuracy: evaluation.examples.length === 0 ? 0 : correct / evaluation.examples.length,
      },
    };
  },
};

/** Suites by kind (`kind` in bench/suites/<id>/config.json). */
export const SUITES: ReadonlyMap<string, Suite> = new Map(
  [smokeSuite, nluSuite, spellingSuite, naiveBayesSuite, calibrationSuite, modelSymbolsSuite, navigationSuite, errorExplanationsSuite, scaleSuite].map((s) => [s.kind, s]));
