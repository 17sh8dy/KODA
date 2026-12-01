# ADR 0005 — Composable operations and multi-step plans

- Status: Accepted (2026-11-30)

## Context

The research phase estimated 40–80 operations for a useful first catalog. That number must not
become a ceiling, and real instructions often need several steps ("make an inventory class and
save it with the player's progress").

## Decision

- Operations are **data** — `OperationDescriptor { id, effect, inputs, outputs }` held in a registry —
  not a closed enum. New operations need no schema change.
- Inputs and outputs are typed with slot types (strings such as `symbol`, `name`, `file`).
- A **Plan** is an ordered list of steps forming a DAG. A step's input is either a literal value or a
  reference to a named output of another step.
- The plan validator rejects: unknown operations, missing/unexpected inputs, duplicate step ids,
  dangling references, slot-type mismatches and cycles.
- A plan's effect is `write` if any step writes; policy (ADR 0004) applies to the whole plan.

## Open research (Phase 1+)

- How natural-language clauses map to steps (coordination, relative/purpose clauses).
- Primitive vs. composite operations; recipes as reusable sub-plans.
- How confidence combines across steps (a plan is no more certain than its least certain step).

## Consequences

- Phase 0 ships only the representation and validator — enough to build on, nothing speculative.
