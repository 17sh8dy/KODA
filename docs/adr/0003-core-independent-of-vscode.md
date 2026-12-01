# ADR 0003 — Core independent of VS Code

- Status: Accepted (2026-11-30)

## Decision

- `@koda/core` contains Koda's logic and has **zero runtime dependencies**.
- It imports neither `vscode` nor any Node built-in (`node:*`, `fs`, `path`, …). It compiles with
  `"types": []` so Node globals are not even visible to it.
- Environment access (files, compiler, editor) is injected by callers through interfaces defined
  in core when needed (from Phase 2 onward).
- Only `packages/extension` imports `vscode`. Nothing imports `bench`.
- No package imports another package's `src/` internals.

## Enforcement

`scripts/check-boundaries.mjs` (run by `npm run check`) fails on any violation, and has its own
tests proving it detects them.

## Consequences

- Core is testable and benchmarkable in plain Node, fast and headless.
- Other front ends (CLI, other editors, a language server) remain possible without a rewrite.
