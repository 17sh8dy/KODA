# KODA

**Understand, navigate and safely change your TypeScript and JavaScript code using plain language. No AI model.**

KODA is a VS Code extension by Nova. You type what you want, such as `rename speed to moveSpeed`, and KODA
works it out with a rule-based interpreter and the TypeScript compiler. Everything runs on your computer,
every change to your code is shown to you first, and when KODA isn't sure, it asks instead of guessing.

**[Install it from the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=NovaDevTools.koda-nova)**
· [What's new](packages/extension/CHANGELOG.md)
· [Full guide and limits](packages/extension/README.md)

## What it can do

| | Try asking |
|---|---|
| **Find and explain** | `find usages of takeDamage` · `where is Player defined` · `explain this` |
| **Change** | `rename speed to moveSpeed` · `delete formatTime` |
| **Create** | `create a class Boss that extends Enemy` · `add a method reload(amount: number) to Player` · `write tests for clamp` |
| **Fix compiler errors** | `fix this error` · `fix all errors in the project` · `add the missing imports` |
| **Reuse your own code** | `save this as a snippet called enemy` · `add enemy called Boss` |
| **Ready-made code** | `create a scene with lights and orbit controls` (Three.js) · `write a debounce function` |

It also works in projects split into several packages, each with its own `tsconfig.json`.

## How a change works

1. KODA reads your request and shows how it understood it.
2. It prepares the change in memory and checks whether the compiler would report new errors.
3. You see the differences for each file. Nothing is written until you press **Apply**.
4. **Undo** reverses it.

KODA never runs your code, installs packages or uses Git.

## What it can't do

- It doesn't invent logic. New functions and methods are outlines for you to fill in, apart from the
  ready-made pieces it ships with and the snippets you save.
- It fixes errors the compiler reports. It can't tell whether working code does what you meant.
- It handles TypeScript and JavaScript only. Python is planned next, starting with finding and explaining code.

## Why no AI?

KODA started as an experiment: how capable can a programming assistant become with conventional software
engineering alone, meaning algorithms, compilers and static analysis? The first interpreter was measured with
reproducible benchmarks: [Phase 1](docs/phase-1-results.md), [Phase 2](docs/phase-2-results.md). Decisions
since then are recorded in [docs/adr](docs/adr).

# Development

## Principles

1. No AI model is required (or included) — see [ADR 0001](docs/adr/0001-deterministic-no-required-models.md).
2. Local-first: no cloud, no external APIs, no network at runtime.
3. The core is independent of VS Code — [ADR 0003](docs/adr/0003-core-independent-of-vscode.md).
4. Every modification is previewed and approved by the user — [ADR 0004](docs/adr/0004-confidence-and-modification-safety-policy.md).
5. Results are measured with reproducible benchmarks — [ADR 0007](docs/adr/0007-benchmark-reproducibility-and-heldout-protection.md).

## Layout

| Path | Contents |
|---|---|
| `packages/core` | `@koda/core` — instruction understanding, plans, safety policy, project-model interfaces, change proposals. No runtime dependencies, no Node or VS Code APIs. |
| `packages/lang-ts` | `@koda/lang-ts` — TypeScript and JavaScript project model (symbols, references, diagnostics, code generation, fixes, snippets) via the TypeScript Compiler API. |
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

To try your own build in VS Code:

```powershell
npm run package
code --install-extension packages/extension/koda.vsix --force
```

Held-out evaluation (run by the dataset author): see [docs/heldout-dataset.md](docs/heldout-dataset.md).

Press **F5** in VS Code to launch the Extension Development Host.

## Runtimes

- **Development Node** (`.nvmrc`, Node 24): builds, unit tests, benchmarks.
- **Extension host Node**: bundled inside VS Code's Electron and chosen by VS Code, not by this repo.
  The integration/perf run records the actual `process.versions.node` / `electron`.

## License

© 2026 Nova. Licensed under the [Apache License 2.0](LICENSE).
