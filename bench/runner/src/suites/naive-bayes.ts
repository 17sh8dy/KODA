import { CATALOG, DEFAULT_POLICY_CONFIG } from "@koda/core";
import { trainNaiveBayes } from "../baselines/naive-bayes.js";
import { macroF1, ratio, wilson } from "../metrics.js";
import type { Suite } from "./types.js";

/**
 * Isolated statistical baseline (ADR 0001): intent only (no slots, plans or linking). Acts when the
 * posterior and margin pass the same thresholds as Koda's default policy; otherwise clarifies.
 */
export const naiveBayesSuite: Suite = {
  kind: "naive-bayes",
  run({ train, evaluation }) {
    const model = trainNaiveBayes(train.examples.map((e) => ({ text: e.text, label: e.intent })));
    const writes = new Set(CATALOG.filter((op) => op.effect === "write").map((op) => op.id));
    const { minConfidence, minMargin } = DEFAULT_POLICY_CONFIG;
    const pairs: { gold: string; predicted: string }[] = [];
    let ok = 0, answered = 0, cw = 0, dispOk = 0, missN = 0, missOk = 0, cleanN = 0, cleanOk = 0;
    for (const e of evaluation.examples) {
      const p = model.predict(e.text);
      const confident = p.posterior >= minConfidence && p.margin >= minMargin;
      const disposition = !confident ? "clarify" : p.label === "unsupported" ? "refuse" : writes.has(p.label) ? "preview" : "execute";
      const expected = e.expect ?? (e.intent === "unsupported" ? "refuse" : writes.has(e.intent) || e.intent === "delete_symbol" ? "preview" : "execute");
      const correct = p.label === e.intent && (!e.steps || e.steps.length === 1);
      pairs.push({ gold: e.intent, predicted: p.label });
      if (p.label === e.intent) ok++;
      if (disposition === expected) dispOk++;
      if (disposition === "execute" || disposition === "preview") {
        answered++;
        if (!correct || expected === "clarify" || expected === "refuse") cw++;
      }
      if ((e.tags ?? []).includes("misspelled")) {
        missN++;
        if (p.label === e.intent) missOk++;
      } else {
        cleanN++;
        if (p.label === e.intent) cleanOk++;
      }
    }
    const n = evaluation.examples.length;
    const ci = wilson(ok, n);
    return {
      metrics: {
        pipeline: "naive-bayes (isolated baseline)",
        examples: n,
        intentAccuracy: ratio(ok, n),
        intentAccuracyLow: ci.low,
        intentAccuracyHigh: ci.high,
        intentMacroF1: macroF1(pairs),
        cleanIntentAccuracy: ratio(cleanOk, cleanN),
        misspelledIntentAccuracy: ratio(missOk, missN),
        dispositionAccuracy: ratio(dispOk, n),
        coverage: ratio(answered, n),
        confidentWrongRate: ratio(cw, answered),
      },
    };
  },
};
