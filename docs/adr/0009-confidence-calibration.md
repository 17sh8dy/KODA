# ADR 0009 — Confidence calibration

- Status: Accepted (2026-11-30)

## Context

The policy (ADR 0004) and symbol linking use thresholds: minimum confidence, minimum margin over
the runner-up interpretation, and the score/lead a symbol candidate needs to be resolved. Phase 1
approved a deterministic grid search over these, on the **dev set only** — ordinary parameter
tuning, not a learned model (ADR 0001).

## Method

`bench/suites/calibration` evaluates approach E over a grid of 2,520 settings
(minConfidence 0.40–0.95, minMargin 0–0.30, linkThreshold 0.50–0.75, linkMargin 0.05–0.25).

1. Keep settings with confident-but-wrong ≤ 2% on dev (1 point below the 3% held-out target).
2. Among those, keep settings whose coverage is within 2 points of the best.
3. Choose the **strictest** of those (lexicographic: minConfidence, minMargin, linkThreshold,
   linkMargin).

Step 2–3 encode the project priority — confidence and safety over execution rate. On a dev set of
~100 examples the coverage surface is nearly flat (all 2,520 settings were feasible; coverage
ranged 0.71–0.83), so a one-example coverage gain is not evidence for loosening safety.

## Decision

Shipped configuration (`DEFAULT_PIPELINE`, id `E-calibrated`), frozen for the Phase 1 held-out run:

| Parameter | Default (A–E comparison) | Shipped |
|---|---|---|
| minConfidence | 0.80 | 0.85 |
| minMargin | 0.15 | 0.30 |
| linkThreshold | 0.60 | 0.75 |
| linkMargin | 0.15 | 0.15 |

Approaches A–E keep the defaults so the comparison between approaches stays like-for-like.

## Consequences

- Partial symbol matches (e.g. "the cache" → `LruCache`) now ask instead of resolving.
- Dev numbers after calibration are optimistic by construction; the held-out run is the honest
  measurement, and no thresholds are changed in response to it.
