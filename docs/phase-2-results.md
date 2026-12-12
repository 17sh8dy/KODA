# Phase 2 results — understanding the project

Status: **complete** (development data). Records: `bench/results/<suite>/*-5ab6afd.json`
(commit `5ab6afd`, clean tree, `reproducible: true`). Reproduce with
`npm run build && npm run bench -- model-symbols navigation navigation-train error-explanations scale`.

Koda now reads TypeScript projects through its own compiler instance in a background worker
(ADR 0010) and answers read-only requests: find usages, go to definition, explain code, explain
errors. It still never changes code.

## Acceptance criteria

| # | Criterion | Result |
|---|---|---|
| 1 | All checks and tests pass; core never imports the TypeScript adapter | ✅ 223 tests; boundary rules extended (compiler only under `packages/extension/src/worker`) |
| 2 | Extracted symbols match the fixture vocabularies | ✅ 141 / 141 — precision 1.00, recall 1.00 |
| 3 | Navigation results equal the compiler oracle | ✅ dev 17/17, train 36/36 executed requests match |
| 4 | Activation unchanged; main bundle < 150 KB; indexing off the main thread | ✅ `activate()` 0.75 ms; main bundle **7.8 KB**; compiler + indexing in the worker |
| 5 | Scale, query and memory reported against goals | ✅ see below (goals met) |
| 6 | Every explanation fact traceable to compiler data | ✅ one sentence per `SymbolFacts` field, tested |
| 7 | No code changes of any kind | ✅ write requests are previewed with "changes arrive in Phase 3"; executor runs only `execute` decisions |
| 8 | Held-out runs on `phase-1-frozen` | ✅ `npm run heldout:phase1` (worktree of the tag); interpreter unchanged — dev metrics byte-identical to Phase 1 |

## Navigation, end to end

Dev instructions with a fixture project and read-only gold steps are interpreted (shipped config,
real extracted vocabulary), executed against the TypeScript project, and compared with a direct
query for the gold target.

| | Considered | Executed (not clarified) | Results equal to oracle |
|---|---|---|---|
| Dev | 19 | 17 (89%) | **17 / 17** |
| Train | 39 | 36 (92%) | **36 / 36** |

The unexecuted ones asked for clarification (e.g. "authentication" → `AuthService` is too weak a
match to act on).

## Error explanations (seeded corpus, 11 files, 31 planted mistakes)

| Metric | Result |
|---|---|
| Planted errors reported at the right line with the right code | 31 / 31 |
| Unexpected diagnostics | 0 |
| Diagnostics with a hand-written explanation | 29 / 32 (90.6%) — goal ≥ 90% |

The 3 uncovered codes (2366, 2556, 2774) were left out of the catalog on purpose. The catalog
(49 codes) was written before the corpus; while building the corpus, two snippets were corrected
because they did not actually contain the intended error under TypeScript 6 — the catalog was not
changed in response.

## Scale (seeded synthetic projects, Node 24, this machine)

| Files | Symbols | Index (load + symbol table) | All diagnostics | References p50 / p95 | Heap growth |
|---|---|---|---|---|---|
| 1,000 | 6,000 | **1.0 s** (goal < 5 s) | 0.5 s | 31 / **44 ms** (goal < 200) | ~158 MB |
| 5,000 | 30,000 | 5.3 s | 7.0 s | 155 / **178 ms** | ~260 MB |

Heap growth is measured with `process.memoryUsage()` around indexing and is approximate (GC timing).
This memory is in addition to VS Code's own TypeScript service — the cost accepted in ADR 0010.

## Extension performance (5 launches, game fixture open)

| | Phase 1 | Phase 2 |
|---|---|---|
| `activate()` median | 0.61 ms | 0.75 ms |
| Main bundle | 59.6 KB | **7.8 KB** (interpreter moved to the worker) |
| Worker bundle | — | 3.66 MB (TypeScript compiler included) |
| Background init (after sidebar ready) | 29 ms | 534 ms (start worker, load compiler, index project) |

## What you can try (F5 → open a TypeScript folder → Koda sidebar)

- "where is takeDamage used" → clickable locations
- "go to the inventory manager"
- put the cursor in a method and ask "what does this do"
- put the cursor on a red squiggle and ask "what does this error mean"

## Caveats

- Fixture projects are small and synthetic; real projects will have more symbols, more ambiguity
  and slower indexing. Only `.ts/.tsx/.mts/.cts` files are analysed; JavaScript projects are not yet.
- Unsaved editor changes are not seen until the file is saved.
- Only the first workspace folder is indexed.
- Explanations are deliberately literal: they state facts (signature, calls, callers, writes),
  not intent.
- The navigation oracle uses the same compiler, so it checks interpretation and plumbing, not the
  compiler itself.
- **Held-out interpretation (added 2026-12-11).** The navigation numbers above cover only requests
  Koda chose to execute, using dev phrasing. On the user's held-out set (200 examples, frozen
  Phase 1 interpreter; see [phase-1-results.md](phase-1-results.md#held-out-results-2026-12-11))
  coverage was 45% (dev: ~90% executed) and confident-but-wrong was 5.6% of answered requests (goal
  ≤ 3%). Expect far more clarification questions on real phrasing, and roughly 1 in 18 answered
  requests aimed at the wrong target. The compiler queries themselves are unaffected; the risk is
  in interpretation. There is still no held-out set for navigation or error explanation themselves.
- **Criterion 8 timing.** `npm run heldout:phase1` first failed on a Windows PATH where the msys2
  `git` precedes Git for Windows (it strips the braces in `^{commit}`); fixed 2026-12-11 by
  resolving the tag with `git rev-list -n 1`.
