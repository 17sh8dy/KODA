# Phase 0 acceptance report

Date: 2026-11-30. Measured at commit `ccf5965` (clean tree). Machine: Windows 11 (10.0.26300),
AMD Ryzen 9 5950X (32 threads). Development Node v24.15.0.

## Results by criterion

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | `npm ci && npm run build && npm test` on a clean clone | **Pass** | Fresh local clone in a temp directory: `npm ci`, `build`, `check`, `test` all exit 0; 87 tests passed |
| 2 | `npm run check` (boundaries + full type check); core has zero runtime deps, no `vscode`/Node imports | **Pass** | `check-boundaries: OK`; boundary checker has its own violation tests |
| 3 | F5 launches the Extension Development Host; sidebar round-trips a message | **Partially verified** | Automated: integration test resolves the real sidebar webview, which loads and posts `ready` to the host. **Not verified by the assistant:** typing an instruction in the UI and seeing the reply — needs a manual F5 check |
| 4 | Integration test uses the installed `Code.exe` with no download | **Pass** | `@vscode/test-electron` source downloads only when `vscodeExecutablePath` is absent; no `.vscode-test/` directory created. Passed with VS Code closed, and with a second VS Code instance (separate profile) running |
| 5 | `perf:extension` reports the separate measurements, bundle size and host runtime | **Pass** | `bench/results/extension-perf/2026-12-01T04-11-45-636Z-ccf5965.json` |
| 6 | Identical `identity` → identical `metrics` | **Pass** | Unit test, plus two real runs: `identity` and `metrics` equal, timings differ (`bench/results/smoke/`) |
| 7 | Held-out guards | **Pass** | Tests: no flag → refused; no location → refused; inside repo → refused; junction pointing into repo → refused; output aggregate-only; ledger appended |
| 8 | Docs committed | **Pass** | 7 ADRs, `architecture.md`, `heldout-dataset.md`, research report |
| 9 | Local git only | **Pass** | No remote configured; nothing pushed or published |

## Performance (5 fresh VS Code launches, isolated profile)

| Measurement | Median | Max | Goal |
|---|---|---|---|
| Module evaluation (Koda's bundle) | 1.22 ms | 1.54 ms | — |
| Host gap (VS Code, between load and `activate()`) | 43.3 ms | 62.4 ms | not Koda's time |
| `activate()` | **0.75 ms** | 0.83 ms | < 50 ms ✅ |
| Sidebar ready (resolve → webview script loaded) | 165 ms | 330 ms | — |
| Background init (Phase 0: no work) | 8.5 ms | 12.9 ms | — |
| Bundle `dist/extension.cjs` | **5,121 B** (2,354 B gzip) | | < 150 KB ✅ |
| Webview `media/` | 3,157 B | | — |

Extension host runtime (measured, not assumed): **Node 24.22.1, Electron 43.8.10, VS Code 1.148.0**.

Observations:

- The first version of the measurement attributed VS Code's load-to-activate gap (~40 ms) to module
  evaluation. A bundle footer mark now separates Koda's own evaluation (~1 ms) from the host gap.
- Sidebar readiness is dominated by webview creation in VS Code, not by Koda's code.
- Both goals are met by a wide margin, but Phase 0 does almost nothing. **Recommendation:** keep
  them as goals until Phase 2 adds indexing, then set budgets from those measurements.

## Smoke benchmark (majority-class baseline, dev set)

`accuracy 0.0833` (1/12) predicting `create_class` for every example. This is the floor that Phase 1
approaches must beat; it exists to exercise the harness.

## Known limitations

- The "another VS Code open" case was simulated with a second instance on a separate profile; your
  normal VS Code profile being open was not tested directly (the test always uses its own profile).
- VS Code prints unrelated warnings from its built-in agent and remote extensions during
  integration runs; they do not affect results.
- Seed datasets are small (25 train / 12 dev) and written by the assistant.
