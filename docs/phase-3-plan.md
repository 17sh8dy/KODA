# Phase 3 plan — safe modification engine

Status: **in progress** (2026-12-15) — steps 1–7 implemented; checked by hand only (no new tests, step 8 not done), at the user's request. Design: [ADR 0011](adr/0011-changesets-and-safe-modification.md).
Roadmap row: "Safe modification engine (changesets, preview, diagnostic diff, undo, history)".

## Goal

Koda can change code — but only through a verified, previewed, atomic, undoable changeset that the
user approves. Phase 3 proves the machinery with the two operations a compiler can do correctly
without generating anything: **rename a symbol** and **delete a symbol**.

## Why this order

Phase 1's held-out run showed the interpreter aims at the wrong target about 1 in 18 times it acts
(5.6% confident-but-wrong, goal ≤ 3%). Phase 3 therefore treats the preview as the safety system:
the resolved target is always stated, diffs are always shown, and nothing is written without approval.
Improving the interpreter itself is a parallel track on **new dev data** (the held-out set is spent;
see Phase 1 results).

## Steps (one commit each, like Phases 1–2)

| # | Step | Done when |
|---|---|---|
| 1 ✅ | **Changeset core** — `Changeset`, file operations, base hashes, path/limit validation, `apply` to an in-memory overlay, `invert`. Pure `@koda/core`. | ADR 0011 → Accepted; unit + property tests: apply∘invert = identity; every out-of-root / forbidden path rejected |
| 2 | **Overlay + diagnostic diff** in `@koda/lang-ts` — project model over an overlay, before/after diagnostics, new/fixed/unchanged. | Diff correct on seeded fixtures (planted breakage detected, pre-existing errors not blamed) |
| 3 | **rename_symbol producer** — language-service rename locations → changeset; conflicts (name already exists, keyword, invalid identifier) refuse with a reason. | Rename never leaves new errors on fixtures; rename-then-rename-back reproduces the original bytes |
| 4 | **delete_symbol producer** — only when verification shows no new errors; otherwise explains what still references it. | Never produces a change with new errors; message names the blockers |
| 5 | **Executor + plan wiring** — `preview` decisions produce a changeset, resolved-target sentence, and verification; multi-step plans compose. | Writes still never `execute` (existing safety test extended to the new path) |
| 6 | **Extension: preview + approve** — diff view, diagnostic-diff panel, approve/reject, unsaved-buffer check, second confirmation on new errors. | Integration tests in real VS Code: approve applies, reject changes nothing |
| 7 | **Apply, undo, history** — atomic `WorkspaceEdit`, editor undo works, history log with inverses, stale-base abort. | Integration: undo restores bytes; editing a file after preview aborts the apply |
| 8 | **Benchmarks, results, records** — rename/delete suites, apply latency, `docs/phase-3-results.md`. | Reproducible run records at a clean commit |

## Acceptance criteria

1. All earlier checks and tests still pass; core stays free of Node/VS Code APIs and the compiler
   stays under `packages/extension/src/worker`.
2. **Zero writes without approval:** every code path that writes is reachable only from the approve
   action (tested by a boundary test, as for criterion 3 in Phase 1).
3. **Zero out-of-root and zero forbidden-file edits** across a hostile-path test corpus.
4. **Rename correctness:** on all fixture projects, after rename the project has no new diagnostics,
   every reference moved, and renaming back reproduces the original bytes.
5. **Atomicity:** an injected failure at any point leaves the working tree byte-identical.
6. **Stale-base and unsaved-buffer protection** demonstrated by integration tests.
7. **Undo** works through both the editor and Koda's history.
8. Performance reported: preview (rename on the 1,000-file synthetic project) goal < 1 s; apply
   goal < 200 ms; activation and main bundle unchanged (ADR 0006).
9. No code execution, installs or git commands anywhere in Phase 3.

## Out of scope

Generation (Phase 4); compiler-guided repair, `fix_error`, `optimize_performance` (Phase 5);
second languages (Phase 6; JavaScript was added early in 0.2.0, see [ADR 0012](adr/0012-javascript-projects.md)); reading unsaved buffers into the model;
multi-root workspaces; delete-and-fix-callers.

## Open questions for the user

1. **Rename scope:** include files outside the first workspace folder? (Default: no.)
2. **Delete:** conservative as specified (refuses when anything still references the symbol), or
   allow "delete anyway" with the new errors shown and a second confirmation? (Default: conservative.)
3. **New dev data for the interpreter:** want a separate track now, or after Phase 3?
