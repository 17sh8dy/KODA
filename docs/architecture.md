# Koda architecture

This document describes the target architecture and marks what exists today (Phase 0).

## Pipeline

```
Instruction ─► Understanding ─► Plan ─► Changeset ─► Verify ─► Preview ─► (user approves) ─► Apply / Rollback
```

These are deliberately separate problems, measured separately:

| Problem | Component | Phase |
|---|---|---|
| Understanding source code | Project model (index, symbols, graphs, conventions) via language adapters | 2 |
| Understanding instructions | NLU pipeline → structured intent | 1 |
| Generating implementations | Operation catalog, primitives, recipes | 4 |
| Making safe modifications | Changesets, overlay, preview, undo, history | 3 |
| Verifying correctness | Syntax → types (diagnostic diff) → lint → tests | 3–5 |

## Components

```
┌──────────────────── packages/extension (VS Code shell) ────────────────────┐
│ activate(): registrations only  │  sidebar webview  │  deferred background │
└────────────────────────────────────┬────────────────────────────────────────┘
                                     │ imports
┌──────────────────────── packages/core (@koda/core) ────────────────────────┐
│ operations: descriptors + registry   (Phase 0)                              │
│ plan: multi-step plan DAG + validator (Phase 0)                             │
│ policy: confidence/safety → disposition (Phase 0)                           │
│ nlu, model, generation, verification interfaces (later phases)              │
└─────────────────────────────────────────────────────────────────────────────┘
        ▲ language adapters (later): lang-ts (TS Compiler API), lang-generic (tree-sitter + LSP)

bench/runner (@koda/bench) ─► uses @koda/core; never imported by core or extension
```

### Dependency rules (enforced by `scripts/check-boundaries.mjs`)

- `@koda/core` has **no runtime dependencies** and imports neither `vscode` nor any `node:` module.
  It is pure computation, so it runs in Node, in the extension host, in tests and in benchmarks alike.
- Only `packages/extension` may import `vscode`.
- No package reaches into another package's `src/` — imports go through the package name.
- Nothing imports `bench`.

## Phase 0 building blocks

### Operations (`core/src/operations`)

An `OperationDescriptor` declares an operation's id, typed inputs/outputs and its **effect**
(`read` or `write`). The registry is a map. Operations are data, not an enum, so the catalog can
grow without schema changes (ADR 0005). Phase 0 registers none in production code.

### Plans (`core/src/plan`)

A `Plan` is a list of steps forming a DAG. A step names an operation and binds each input either to
a literal value or to an output of an earlier step (`{ ref: { step, output } }`). The validator
rejects unknown operations, missing/extra inputs, dangling references, slot-type mismatches and cycles.
This is the substrate for multi-step instructions ("create a class X and use it in Y").

### Policy (`core/src/policy`)

A pure function maps an assessment (confidence, margin over the runner-up interpretation, unresolved
slots, contradictions, effect) to a disposition — `execute`, `preview`, `clarify`, `refuse` — plus
reasons. Invariant: **a `write` effect never yields `execute`** (ADR 0004).

### Extension activation vs. initialization (ADR 0006)

`activate()` only registers the view and commands. Background initialization starts only after the
sidebar reports it is ready, and is cancellable. Timing marks separate module evaluation,
`activate()`, sidebar readiness and background initialization.

### Benchmarks (ADR 0007)

Run records separate `identity` (what was run), `metrics` (must be deterministic), `timings` and
`environment` (expected to vary). Held-out data lives outside the repository.
