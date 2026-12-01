# ADR 0004 — Confidence and modification safety policy

- Status: Accepted (2026-11-30)

## Context

Confidence and safety matter more than execution rate. Koda must distinguish instructions it
understood from uncertain interpretations, and must never silently change user code.

## Decision

Every interpreted request receives a **disposition** from a pure policy function:

| Disposition | Meaning |
|---|---|
| `execute` | Run without further confirmation. **Only possible for `read` effects.** |
| `preview` | Show the exact change; apply only after user approval. |
| `clarify` | Ask the user a concrete question (offering choices) instead of guessing. |
| `refuse` | The request is contradictory or unsupported; explain why. |

Rules, evaluated in order:

0. Unsupported request (not something Koda handles, e.g. not about code) → `refuse`.
   *(Added in Phase 1.)*
1. Contradictions → `refuse`.
2. Unresolved required slots → `clarify`.
3. Confidence below `minConfidence`, or margin over the runner-up interpretation below
   `minMargin` → `clarify`.
4. `write` effect → `preview` (never `execute`).
5. Otherwise (`read` effect) → `execute`.

Each disposition carries machine-readable reasons so the UI can explain itself.

**Invariant:** a `write` effect never yields `execute`. In v1 *every* modification requires preview
and approval — not only "significant" ones. Relaxing this for trivial edits would require a new ADR
and explicit approval.

Thresholds are versioned configuration (`DEFAULT_POLICY_CONFIG`), recorded in benchmark runs.
Phase 1 will calibrate them on the development set — never on held-out data.

## Consequences

- Koda will sometimes ask when it could have guessed right; this is intended and is measured
  (clarification rate vs. confident-but-wrong rate).
