import { performance } from "node:perf_hooks";
import {
  createSpellingCorrector,
  GENERAL_WORDS,
  lexiconWordsFor,
  normalize,
  tokenize,
  vocabularyWords,
  type SpellingCorrector,
  type Token,
} from "@koda/core";
import { hashString } from "../hash.js";
import { percentile, ratio, round } from "../metrics.js";
import { corruptWord, createRng } from "../noise.js";
import type { Suite, SuiteContext } from "./types.js";

export interface SpellingSuiteConfig {
  readonly mode: "levenshtein" | "weighted";
  readonly confusionSets: boolean;
  readonly phonetic: boolean;
  readonly projectFirst: boolean;
  /** Probability that an eligible word (letters only, length ≥ 3) is corrupted. */
  readonly rate: number;
  /** Independent noise passes per example (more samples from a small dataset). */
  readonly passes?: number;
}

const eligible = (t: Token) => t.kind === "word" && !t.protected && /^[a-z]{3,}$/.test(t.norm);

/**
 * Token-level spelling benchmark: corrupts words with known originals and measures whether the
 * corrector restores them, and how often it changes words that were correct. Examples tagged
 * "misspelled" are skipped (their text already contains real typos with no known original).
 */
export const spellingSuite: Suite = {
  kind: "spelling",
  run(context: SuiteContext) {
    const config = context.config as unknown as SpellingSuiteConfig;
    const lexiconWords = lexiconWordsFor();
    const correctors = new Map<string, SpellingCorrector>();
    const correctorFor = (vocabularyId: string | undefined) => {
      const key = config.projectFirst ? (vocabularyId ?? "") : "";
      let c = correctors.get(key);
      if (!c) {
        const vocabulary = vocabularyId ? context.vocabularies.get(vocabularyId) : undefined;
        c = createSpellingCorrector({
          mode: config.mode,
          confusionSets: config.confusionSets,
          phonetic: config.phonetic,
          lexiconWords,
          generalWords: GENERAL_WORDS,
          ...(config.projectFirst && vocabulary ? { projectWords: vocabularyWords(vocabulary) } : {}),
        });
        correctors.set(key, c);
      }
      return c;
    };

    let corrupted = 0;
    let detected = 0;
    let restored = 0;
    let cleanInNoisy = 0;
    let falseInNoisy = 0;
    let cleanWords = 0;
    let falseInClean = 0;
    let protectedChanged = 0;
    const latencies: number[] = [];

    for (const example of context.evaluation.examples) {
      // Examples tagged "misspelled" contain real typos, so their text is not a clean reference.
      if ((example.tags ?? []).includes("misspelled")) continue;
      const corrector = correctorFor(example.context?.vocabulary);
      const clean = tokenize(normalize(example.text));
      const cleanFixed = corrector.correct(clean).tokens;
      clean.forEach((original, i) => {
        if (original.protected) {
          if (cleanFixed[i]!.norm !== original.norm) protectedChanged++;
        } else if (eligible(original)) {
          cleanWords++;
          if (cleanFixed[i]!.norm !== original.norm) falseInClean++;
        }
      });
      for (let pass = 0; pass < (config.passes ?? 1); pass++) {
      const rng = createRng(context.seed ^ hashString(example.id) ^ Math.imul(pass + 1, 0x9e3779b1));
      const isCorrupted: boolean[] = [];
      const noisy = clean.map((t) => {
        if (!eligible(t) || rng() >= config.rate) {
          isCorrupted.push(false);
          return t;
        }
        const word = corruptWord(t.norm, rng);
        isCorrupted.push(word !== t.norm);
        return { ...t, text: word, norm: word };
      });

      const t0 = performance.now();
      const fixed = corrector.correct(noisy).tokens;
      latencies.push(performance.now() - t0);

      clean.forEach((original, i) => {
        if (original.protected) {
          if (fixed[i]!.norm !== original.norm) protectedChanged++;
          return;
        }
        if (!eligible(original)) return;
        if (isCorrupted[i]) {
          corrupted++;
          if (fixed[i]!.norm !== noisy[i]!.norm) detected++;
          if (fixed[i]!.norm === original.norm) restored++;
        } else {
          cleanInNoisy++;
          if (fixed[i]!.norm !== original.norm) falseInNoisy++;
        }
      });
      }
    }

    return {
      metrics: {
        mode: config.mode,
        corruptedWords: corrupted,
        restorationRate: ratio(restored, corrupted),
        detectionRate: ratio(detected, corrupted),
        falseCorrectionRate: ratio(falseInNoisy, cleanInNoisy),
        cleanTextFalseCorrectionRate: ratio(falseInClean, cleanWords),
        cleanTextFalseCorrections: falseInClean,
        protectedTokensChanged: protectedChanged,
      },
      timings: {
        perInstructionP50Ms: round(percentile(latencies, 50), 3),
        perInstructionP95Ms: round(percentile(latencies, 95), 3),
      },
    };
  },
};
