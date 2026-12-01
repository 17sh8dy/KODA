# ADR 0001 — Deterministic implementation; no required models

- Status: Accepted (2026-11-30)

## Context

Koda's purpose is to measure how far conventional, deterministic engineering can go at
understanding instructions, generating, modifying and verifying code.

## Decision

1. The production implementation is deterministic and **must not require any learned model** —
   no LLMs, no neural networks, no trained classifiers, no embeddings.
2. Classical statistical methods (e.g. naive Bayes, n-gram counts) may be explored **only as
   isolated experimental baselines** in `bench/`, never on the production path.
3. Hand-curated data (dictionaries, synonym lexicons, concept hierarchies, templates) is allowed:
   it is authored knowledge, not a learned model.
4. Optional model integration is out of scope for the initial implementation and will be revisited
   only with explicit approval. If it is ever added it must remain optional.
5. No cloud services, external APIs or network access at runtime.

## Consequences

- Capability is bounded by engineered knowledge; benchmarks must expose those limits honestly.
- Behaviour is reproducible and explainable: every decision can be traced to a rule or a score.
