# ADR 0007 — Benchmark reproducibility and held-out protection

- Status: Accepted (2026-11-30)

## Run records

Every benchmark run writes a JSON record to `bench/results/` with four sections:

| Section | Contents | Expectation |
|---|---|---|
| `identity` | git commit, dirty flag, `reproducible` flag, runner version, suite id, SHA-256 of the canonical config, SHA-256 per dataset file, seed | Defines the run |
| `metrics` | All scored results | **Identical** for identical `identity` |
| `timings` | Per-stage durations | Varies (measurement) |
| `environment` | Timestamp, Node version, OS, architecture, CPU model | Varies |

- Identical commit, configuration, datasets and seed must produce identical `metrics`. Timestamps,
  timings and machine metadata are expected to differ and are not compared.
- A run on a dirty working tree is recorded with `reproducible: false`. Files under
  `bench/results/` (benchmark output) are excluded from the dirty check.
- Line endings are normalized (`.gitattributes`) so dataset hashes match across checkouts.

## Held-out protection

See [docs/heldout-dataset.md](../heldout-dataset.md). Summary:

- Held-out data lives **outside the repository**, located via `KODA_HELDOUT_DIR` or `--heldout-dir`.
  No default. Paths resolving inside the repository are refused.
- Held-out data is loaded only with an explicit `--heldout` flag.
- Held-out runs output and record **aggregate metrics only** plus per-file hashes, and are appended
  to `bench/results/heldout-ledger.jsonl`.
- **Aggregate-only output protects evaluation results; it does not prevent direct access to the
  dataset files.** Access separation relies on location outside the workspace, the assistant's
  permission prompts (optionally a deny rule the user manages) and the working rule that the
  assistant never reads held-out data or runs held-out evaluations unless explicitly asked.
- Tuning (thresholds, lexicons, weights) uses `train`/`dev` only.

## Baselines

Classical statistical baselines (ADR 0001) live in `bench/` as isolated suites and are compared
against deterministic approaches using the same records.
