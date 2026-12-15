# ADR 0011 — Changesets and safe modification

- Status: Accepted (2026-12-11) — core data model and rules implemented in Phase 3 step 1

## Context

ADR 0004 fixes the policy: a `write` effect never executes; it is previewed and applied only after
approval. Phase 3 builds the machinery behind "preview" and "approve". The Phase 1 held-out result
(confident-but-wrong 5.6% of answered requests, goal ≤ 3%) means the interpreter will sometimes aim
at the wrong target, so this machinery is the real safety net, not a formality.

## Decision

**1. A change is data: a `Changeset`.** An immutable value in `@koda/core`, with no file-system or
VS Code access. It holds file operations — `edit` (text edits against a *base* file), `create`,
`delete`, `move` — plus a human description and the plan step that produced it. Every `edit` and
`delete` records the SHA-256 of the file content it was computed against.

**2. Nothing is applied to a stale base.** Before applying, every recorded hash is compared with the
current content. Any mismatch aborts the whole changeset with nothing written, and Koda says which
file changed.

**3. Changesets are verified before they are shown.** Koda applies the changeset to an in-memory
*overlay* of the project (never to disk), re-runs diagnostics, and computes a **diagnostic diff**
(new / fixed / unchanged). The preview shows the diff of the code *and* the diagnostic diff, and
states the resolved target in plain words ("rename `Player.speed` → `moveSpeed`, 14 places in 5
files"), so a misread target is visible before approval.
- New *errors* introduced by the change: approval is still possible but requires an explicit
  second confirmation naming the errors.
- Verification failure (compiler crash, timeout): the preview says "not verified" and never
  presents the change as checked.

**4. Application is atomic and undoable.** The extension applies a changeset as one VS Code
`WorkspaceEdit`, so the editor's own undo reverts it and a failure applies nothing. Koda also keeps
a **history** (workspace storage, not the repo) of applied changesets with their inverses, so an
"undo that change" works after the editor's undo stack is gone, subject to the stale-base rule.

**5. Hard limits, enforced in core, tested.**
- A changeset may only touch files inside the project root (after normalizing `..`, symlinks and
  drive letters). Any other path rejects the whole changeset.
- Only recognized source file types may be edited or deleted (no `.git`, `node_modules`, lockfiles,
  config) in Phase 3.
- A step that changes more than a configured number of files (default 25) requires the user to
  expand the list before approving.
- Koda never runs project code, tests, installs or git commands in Phase 3.

**6. Operations are implemented as changeset producers.** In Phase 3 only compiler-derivable
operations are implemented: `rename_symbol` (via the language service's rename locations) and
`delete_symbol` (only if the verification shows no new errors; otherwise the preview says what
still references it). Generation (`create_*`, `add_*`, `generate_tests`) is Phase 4; `fix_error`
and `optimize_performance` are Phase 5. Unimplemented write operations keep returning the Phase 2
"not available yet" message.

**7. Unsaved editor buffers are never silently ignored.** If any file the changeset touches (or
that the rename would reach) has unsaved changes, Koda asks the user to save first. Reading live
buffers into the project model is a separate, later decision.

## Implementation notes (step 1)

- The base hash is SHA-256 over the UTF-8 text *as the adapter read it*. Core has no Node globals, so
  `sha256Hex` is implemented in core and checked against Node's `crypto` in tests; the extension must
  hash with the same function, never its own.
- Operations in one changeset are all checked against the *original* files and may not touch the same
  path twice, so order never matters. Paths that differ only by case count as the same file (Windows).
- `checkPath` is pure string logic. It rejects absolute paths, drive letters and `:` streams,
  backslashes, `..`, empty segments, trailing dot/space, control characters, Windows reserved names,
  `.git`/`node_modules`/`.vscode` and every extension except `.ts .tsx .mts .cts`. It **cannot see
  symlinks or the real root**; step 7 must resolve the real path of every target and re-check
  containment before writing.
- Inverse changesets carry hashes of the *after* state, so undoing over a file edited since is refused.

## Consequences

- Preview and verification run in the analysis worker; the main thread stays free (ADR 0006/0010).
- The "stale base" rule means Koda will sometimes refuse after you keep typing; that is intended.
- History adds a small amount of persistent state under VS Code's workspace storage.
- Delete is deliberately conservative; a "delete and fix callers" feature is not in Phase 3.
- Held-out protection (ADR 0007) is unchanged: Phase 3 tuning uses new development data only.
