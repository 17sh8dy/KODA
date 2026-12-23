# KODA

**KODA** is an experiment: how capable can a programming assistant become using conventional
software engineering — deterministic algorithms, compilers, static analysis — **without any AI model**?

It is a VS Code extension backed by an editor-independent core. KODA must understand projects,
interpret informal (even misspelled) instructions, generate and modify code, and **verify** its own work.
When it is not confident, it asks instead of guessing.

> Status: **Phase 3 — safe modification, plus JavaScript (0.2.0).** KODA answers read-only requests (find usages, go
> to definition, explain code, explain errors) and renames or deletes symbols after you approve a
> preview, in TypeScript and JavaScript projects ([ADR 0012](docs/adr/0012-javascript-projects.md)). Results: [Phase 1](docs/phase-1-results.md), [Phase 2](docs/phase-2-results.md).
> Phase 3 has no benchmark report yet. To try it: `npm run package`, then
> `code --install-extension packages/extension/koda.vsix`.

## Principles

1. No AI model is required (or included) — see [ADR 0001](docs/adr/0001-deterministic-no-required-models.md).
2. Local-first: no cloud, no external APIs, no network at runtime.
3. The core is independent of VS Code — [ADR 0003](docs/adr/0003-core-independent-of-vscode.md).
4. Every modification is previewed and approved by the user — [ADR 0004](docs/adr/0004-confidence-and-modification-safety-policy.md).
5. Results are measured with reproducible benchmarks — [ADR 0007](docs/adr/0007-benchmark-reproducibility-and-heldout-protection.md).

## Layout

| Path | Contents |
|---|---|
| `packages/core` | `@koda/core` — instruction understanding, plans, safety policy, project-model interfaces, read-only executor. No runtime dependencies, no Node or VS Code APIs. |
| `packages/lang-ts` | `@koda/lang-ts` — TypeScript and JavaScript project model (symbols, references, facts, diagnostics, conventions) via the TypeScript Compiler API. |
| `packages/extension` | The VS Code extension (the only package that imports `vscode`). |
| `bench/runner` | `@koda/bench` — benchmark CLI, dataset validation, run records, held-out guard. |
| `bench/datasets` | Development datasets (`train`, `dev`). **Held-out data lives outside the repo.** |
| `bench/results` | Committed run records and the held-out evaluation ledger. |
| `docs` | Architecture, ADRs, research report, held-out dataset guide. |

## Commands

```powershell
npm ci                    # install exact, locked dev dependencies
npm run build             # compile core + bench, bundle the extension
npm run check             # package-boundary rules + full type check
npm test                  # unit tests (Vitest, plain Node)
npm run test:integration  # extension tests inside the installed VS Code (no download)
npm run perf:extension    # timing over 5 fresh launches + bundle size (-- --runs N, -- --no-record)
npm run bench -- --all    # run every benchmark suite on development data and write run records
npm run bench -- nlu-e --details   # one suite, plus per-example rows (dev only)
npm run interpret -- "creat a clas for inventory" --vocab game   # debug one instruction
```

Held-out evaluation (run by the dataset author): see [docs/heldout-dataset.md](docs/heldout-dataset.md).

Press **F5** in VS Code to launch the Extension Development Host.

## Runtimes

- **Development Node** (`.nvmrc`, Node 24): builds, unit tests, benchmarks.
- **Extension host Node**: bundled inside VS Code's Electron and chosen by VS Code, not by this repo.
  The integration/perf run records the actual `process.versions.node` / `electron`.

## License

© 2026 Nova. Licensed under the [Apache License 2.0](LICENSE).
