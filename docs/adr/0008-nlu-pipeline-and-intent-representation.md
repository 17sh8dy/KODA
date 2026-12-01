# ADR 0008 — NLU pipeline and intent representation

- Status: Accepted (2026-11-30)

## Context

Phase 1 turns informal, possibly misspelled instructions into structured interpretations without
any learned model (ADR 0001). Understanding instructions is a separate problem from understanding
code; Phase 1 uses fixture vocabularies in place of the Phase 2 project model.

## Representation

`Interpretation` (`packages/core/src/nlu/types.ts`):

- `steps`: one or more `InterpretedStep`s — an operation id plus slots. Slots are text, a symbol
  mention (with ranked candidates and an optional resolution), an editor reference
  (`selection`/`file`) or a reference to another step's output.
- `confidence`, `margin`, `corrections`, `unresolved`, `unsupported`.
- `plan`: the steps as a Phase 0 `Plan`, validated against the operation catalog.
- `decision`: the Phase 0 policy disposition (`execute`/`preview`/`clarify`/`refuse`).
- `clarification`: a concrete question with choices when the disposition is `clarify`.
- `trace`: a human-readable record of every stage.

## Pipeline

Pure functions in `@koda/core`, each separately testable and timed:

1. normalize → 2. tokenize (identifier-aware; code spans protected) → 3. spelling correction
→ 4. lemmatize → 5. concept mapping (multi-word expressions first) → 6. clause chunking
→ 7. operation scoring against descriptor signatures → 8. linking to project symbols and editor
context → 9. assembly into a plan, confidence, policy decision and clarification.

Approaches A–E (`docs/phase-1-results.md`) are configurations of this one pipeline, so they are
compared on equal terms.

## Operations are data

Operation semantics live in the catalog (`operations/catalog.ts`); how each operation is expressed
in language lives in signatures and the lexicon (`nlu/lexicon/`). Adding an operation must not
require pipeline code changes — tested by the extensibility experiment (`delete_symbol`).

## Labels and gold format

The label set is frozen for Phase 1 (`bench/runner/src/labels.ts`). Dataset format v2 adds
optional `steps`, `context` and `expect` (gold disposition) — see `docs/heldout-dataset.md`.

## Consequences

- Every decision is explainable via the trace.
- Interpretation quality is bounded by authored knowledge (lexicon, signatures); benchmarks expose
  where that knowledge runs out.
