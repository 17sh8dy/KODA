# ADR 0010 — TypeScript project model in an analysis worker

- Status: Accepted (2026-12-01)

## Context

Phase 2 makes Koda understand real TypeScript projects: symbols, references, definitions,
diagnostics and conventions, plus the read-only requests built on them (find usages, go to
definition, explain code, explain errors). The TypeScript compiler is about 9 MB of JavaScript and
analysing a project can take seconds; neither may slow down VS Code (ADR 0006).

## Decision

1. **Interfaces in core.** `ProjectModel` (`packages/core/src/project/types.ts`) is a plain,
   synchronous interface. Core also holds the executor and the explanation/error-catalog logic,
   so they stay testable and benchmarkable without VS Code.
2. **Adapter package `@koda/lang-ts`.** Implements `ProjectModel` with the TypeScript Compiler API
   (`typescript` 6.0.3, pinned; ADR 0002) via a `LanguageService` with incremental file versions.
3. **Analysis worker.** The extension runs the adapter, the interpreter and the executor in a
   Node `worker_threads` worker (`dist/worker.cjs`). The main bundle never imports the compiler —
   enforced by `scripts/check-boundaries.mjs` — and the worker starts only after the sidebar is
   ready. The main thread only renders results and opens editors.
4. **Koda's own compiler instance**, rather than querying VS Code's TypeScript service. This keeps
   all logic headless and benchmarkable and independent of which extensions are installed.
   Cost: a second copy of the project's type information in memory, measured and reported.
5. **Read-only in Phase 2.** Write operations are still interpreted and previewed as text, with
   a note that changes arrive in Phase 3.

## Symbols

Top-level classes, interfaces, functions, type aliases, enums and variables, plus members of
classes (methods, properties, accessors) and interfaces. Constructors and local declarations are
not symbols. Qualified names are `Name` or `Container.member`.

## Consequences

- The Phase 1 fixture vocabularies become real fixture projects; extracted symbols must match them.
- The held-out evaluation of Phase 1 runs on the git tag `phase-1-frozen`
  (`npm run heldout:phase1`), unaffected by Phase 2.
