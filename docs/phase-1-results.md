# Phase 1 results — instruction understanding

Status: **development complete, configuration frozen, held-out evaluation DONE (2026-12-11) — primary
criterion NOT met** (confident-but-wrong 5.6% vs ≤ 3%; see *Held-out results*). Sections 1–8 below are
on **development data written by the assistant** and are optimistic: development iterated on the dev
set, and the general word list gained a few dev-flagged common words (see *Caveats*). The held-out
numbers are the honest measurement.

Records: `bench/results/<suite>/*-75edbee.json` (commit `75edbee`, clean tree, `reproducible: true`).
Reproduce with `npm run build && npm run bench -- --all`.

## 1. Approach comparison (dev, 104 examples; A–E at default thresholds)

| | A keywords | B + Levenshtein | C + SymSpell/lexicon | D + frames | E + linking | **Shipped** (E, calibrated) | Naive Bayes (isolated baseline) |
|---|---|---|---|---|---|---|---|
| Intent accuracy | 0.69 | 0.77 | 0.92 | 0.97 | 0.97 | **0.97** (95% CI 0.92–0.99) | 0.78 |
| — clean / misspelled | 0.79 / 0.32 | 0.78 / 0.73 | 0.91 / 0.95 | 0.96 / 1.00 | 0.96 / 1.00 | **0.96 / 1.00** | 0.74 / 0.91 |
| Plan exact match | 0.54 | 0.64 | 0.83 | 0.91 | 0.98 | **0.98** | — |
| Multi-step exact | 0 | 0 | 0 | 1.00 | 1.00 | **1.00** (6) | — |
| Slot accuracy | 0.58 | 0.69 | 0.80 | 0.94 | 0.99 | **0.99** | — |
| Disposition accuracy | 0.65 | 0.72 | 0.88 | 0.92 | 0.98 | **0.97** | 0.74 |
| Coverage (acted) | 0.62 | 0.69 | 0.84 | 0.88 | 0.82 | **0.81** | 0.83 |
| **Confident-but-wrong** (of acted) | 0.31 | 0.26 | 0.17 | 0.13 | 0.012 | **0.012** (1/84; CI 0.002–0.064) | 0.22 |
| Unnecessary clarification | 0.03 | 0.05 | 0.01 | 0.01 | 0.01 | 0.02 | — |
| Unsupported refused | 1.00 | 0.89 | 1.00 | 1.00 | 1.00 | 1.00 | — |
| Writes executed | 0 | 0 | 0 | 0 | 0 | 0 | — |
| Latency p95 (ms) | 0.04 | 2.2 | 0.20 | 0.16 | 0.94 | 0.95 | — |

What each step buys:

- **A → B** (edit distance): misspelled intent accuracy 0.32 → 0.73, but plain Levenshtein also
  "corrects" valid words and cannot handle inflections.
- **B → C** (weighted SymSpell, lemmatization, multi-word expressions, concepts): the largest jump in
  intent accuracy (0.77 → 0.92).
- **C → D** (clause frames): ignoring argument phrases when choosing the operation ("write tests *for
  the Matrix class*") and multi-step plans; intent 0.97, plan match 0.91.
- **D → E** (linking + editor context + clarification): the **safety** step — confident-but-wrong
  drops from 13% to 1.2% because ambiguous, unknown or unselected targets now trigger questions.
- The **naive Bayes** baseline (classical statistics, trained on train) beats keyword matching and
  handles typos via character trigrams, but at 22% confident-but-wrong it is not safe to act on.

Train split (196) with the shipped config: intent 0.97, plan 0.96, confident-but-wrong 0.007 —
no large train/dev gap.

## 2. Ablations (E, dev)

| Removed | Intent | Plan | Coverage | Confident-but-wrong |
|---|---|---|---|---|
| nothing (E) | 0.971 | 0.975 | 0.817 | 0.012 |
| lemmatization | 0.846 | 0.788 | 0.683 | 0.042 |
| frames (clause analysis) | 0.923 | 0.888 | 0.779 | 0.049 |
| multi-word expressions | 0.962 | 0.963 | 0.789 | 0.012 |
| confusion rules (were→where) | 0.962 | 0.963 | 0.808 | 0.012 |
| phonetic fallback | 0.962 | 0.975 | 0.808 | 0.012 |
| project words in spelling | 0.971 | 0.975 | 0.817 | 0.012 |

Lemmatization and clause frames carry the most weight. Phonetic matching, confusion rules and
project-aware spelling each change at most one dev example — the dev set is too small to show their
value; the held-out set and Phase 2's real vocabularies will tell more.

## 3. Robustness to synthetic typos (E, dev; noise applied per word)

| Noise rate | Intent | Plan | Confident-but-wrong |
|---|---|---|---|
| 0% | 0.971 | 0.975 | 0.012 |
| 5% | 0.971 | 0.963 | 0.012 |
| 10% | 0.971 | 0.963 | 0.012 |
| 10% incl. identifiers | 0.971 | 0.950 | 0.012 |
| 20% | 0.952 | 0.925 | 0.025 |

Synthetic noise uses the same physical keyboard model as the corrector's weights, so it is
somewhat favourable; real misspellings are in the dev set (22 examples, all intents correct) and
will be in the held-out set.

## 4. Spelling (token level, dev, 518 corrupted words over 10 noise passes)

| | Restored | Detected | False corrections (noisy text) | False corrections (clean text) |
|---|---|---|---|---|
| B: Levenshtein | 0.64 | 0.72 | 0.3% | 0.3% (1 word) |
| C: weighted SymSpell + confusion + phonetic + project words | **0.83** | **0.92** | 0% | 0% |

## 5. Extensibility experiment — adding `delete_symbol` with data only

| | Intent | Coverage | Confident-but-wrong |
|---|---|---|---|
| Before (operation unknown; commit `c5b920b`) | 0 / 15 | 1 / 15 | 1 / 1 (a read-only `find_usages`) |
| After (commit `e1f0e14`) | **15 / 15** | 12 / 15 | **0 / 12** |

- The change touched **3 data files, 9 insertions, 2 deletions** (catalog descriptor, `REMOVE`
  concept, one signature) and **no pipeline code**.
- Before the operation existed, Koda asked for clarification on 14 of 15 delete requests — it
  did not invent a destructive interpretation.
- The new data exposed one pipeline bug (gerund purpose clauses were detected on lemmas, so "for
  deleting products" broke once "delete" became a lexicon word), fixed in `fba3b90` with a test.
- Remaining clarifications: "delete the jump method" ("jump" is also a navigation verb) and
  "delete formatTime, it is not used anymore" (the second clause reads as a usages request).

## 6. Calibration (ADR 0009)

2,520-point grid on dev; all points kept confident-but-wrong ≤ 2%, coverage ranged 0.71–0.83.
Chosen (strictest within 2 points of best coverage): **minConfidence 0.85, minMargin 0.30,
linkThreshold 0.75, linkMargin 0.15** — coverage 0.81, confident-but-wrong 0.012 on dev.

## 7. Performance

| | Result | Goal |
|---|---|---|
| Interpretation latency (shipped, dev) | p50 0.12 ms, p95 0.95 ms | p95 < 20 ms ✅ |
| Interpreter construction (spelling index, lexicon) | 12–24 ms | — |
| Extension `activate()` (5 launches) | median 0.61 ms | < 50 ms ✅ |
| Module evaluation | median 2.5 ms | — |
| Background init (now builds the interpreter) | median 29 ms, after sidebar ready | — |
| Extension bundle | 59.6 KB (23.7 KB gzip) | < 150 KB ✅ |

Host runtime: VS Code 1.148.0, Node 24.22.1, Electron 43.8.10.

## 8. Acceptance status

| # | Criterion | Status |
|---|---|---|
| 1 | Phase 0 checks pass; core has no deps / no Node or VS Code imports | ✅ (`npm run check`, 190 tests) |
| 2 | Reproducible dev records for A–E, ablations, baselines; comparison table | ✅ (this document) |
| 3 | Writes never get `execute` across every dataset example | ✅ (`bench/runner/test/safety.test.ts`, all approaches) |
| 4 | **Held-out**: confident-but-wrong ≤ 3% (primary); intent ≥ 90% clean / ≥ 85% misspelled (goals) | ❌ **not met**: confident-but-wrong 5.6% (CI 2.4–12.4%); intent 74.0% (goal missed; misspelled untestable, n = 4). See *Held-out results* |
| 5 | False corrections of valid words ≤ 1% (dev) | ✅ 0% |
| 6 | p95 < 20 ms | ✅ 0.95 ms |
| 7 | Extensibility experiment reported | ✅ 0 pipeline lines changed; 15/15 intent, 0 confident-wrong |
| 8 | No code modified or executed; no remote/push/publish | ✅ |

## Caveats

- **Who wrote the data.** Train (196), dev (104) and extensibility (15) were all written by the
  assistant, which also wrote the lexicon. Shared phrasing habits inflate these numbers.
- **Dev was used for development.** Error analysis on dev drove several general fixes (listed in
  the commit history). A few dev-flagged common words ("rate", "book", "sea", …) were added to the
  general word list among several hundred others.
- **Smaller than planned.** The plan targeted ~300 train / ~150 dev; the sets are ~200 / ~100, so
  confidence intervals are wide (e.g. confident-but-wrong 95% CI 0.2%–6.4%).
- **Fixture vocabularies.** Linking is tested against small synthetic symbol lists; Phase 2 will
  extract real ones.
- **Known misses:** quoted error messages typed without quotes ("what does cannot find name mean"),
  partial names like "the cache" → `LruCache` (now asks), "authentication" → `AuthService`
  (prefix match too weak), idioms such as "make the build pass".
- **Plan deviations:** the concept hierarchy is used minimally (question words, code-unit kinds);
  the naive Bayes baseline lives in `bench/runner/src/baselines/` rather than a separate package;
  C and D landed in one step.

## Held-out results (2026-12-11)

Run by the user with `npm run heldout:phase1` on the frozen tag `phase-1-frozen` (`f96883f`),
clean tree, 200 examples written by the user outside this repository (file sha256 `281ff1059158…`).
Aggregates only; each suite is in `bench/results/heldout-ledger.jsonl` and
`bench/results/<suite>/*-f96883f-heldout.json`. Calibration was not run on held-out data. The
configuration was not changed in response to these numbers.

| Metric (shipped config, `nlu-shipped`) | Held-out | Goal |
|---|---|---|
| Intent accuracy | **74.0%** (95% CI 67.5–79.6) | ≥ 90% clean — ❌ |
| Intent accuracy, misspelled | 75% (**n = 4**, not measurable) | ≥ 85% — untestable |
| Confident-but-wrong, of answered (primary) | **5.6%** (CI 2.4–12.4) | ≤ 3% — ❌ |
| Confident-but-wrong, of all examples | 2.5% | (not the criterion) |
| Coverage (answered) | 45% | — |
| Clarification rate | 49% (27% of the questions judged unnecessary) | — |
| `unsupported` refusal rate | 40% | — |
| Writes executed | 0 | 0 ✅ |

- **Dev-to-held-out gap.** On the train split intent was 0.97 and confident-but-wrong 0.7%; on dev,
  confident-but-wrong was 1.2% at 81% coverage. Held-out is 74% / 5.6% at 45% coverage: the pipeline
  is tuned to the assistant-written phrasing. Expected, and the reason the set exists.
- **Safety layer works but costs coverage.** D → E cut confident-but-wrong from 8.5% to 5.5% and
  coverage from 53% to 45%; Koda asks about half the time and over a quarter of those questions were
  unnecessary.
- **Baseline.** Naive Bayes: intent 59%, confident-but-wrong 39.8%, so Koda is far safer.
- **Noise robustness (E).** With 5 / 10 / 20% injected typos: intent 73.5 / 72.5 / 71.0%,
  confident-but-wrong 5.6 / 6.6 / 7.8%. Typos are not the main weakness; unfamiliar phrasing is.
- **Plan/slot metrics read 0.** The held-out file has little or no gold `steps`, so
  `planExactMatch` and `slotAccuracy` are not scored; they do not mean every plan was wrong.
- **Mitigation.** Writes can never execute (criterion 3) and every change is previewed (ADR 0004),
  so a confident misread surfaces as a rejectable preview, not damage.
- **Contamination rule.** This set has now been evaluated once. Do not tune against it. Improve the
  interpreter with new *dev* data and use this set only as a final check.
- **Process notes.** The first attempts failed before evaluating anything: (1) `^{commit}` braces
  stripped by the msys2 git earlier on PATH (fixed in `scripts/heldout-phase1.mjs` with
  `rev-list -n 1`); (2) four `unsupported` examples carried `expect: "clarify"`, which the
  validator rejects; the field was removed.
