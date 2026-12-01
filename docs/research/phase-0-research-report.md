# Phase 0 research report

Date: 2026-11-30. Repository state at time of research: empty directory, no git repository.
Decisions taken after this report are recorded in `docs/adr/`.

## 1. Prior art

| Area | Systems | Lesson |
|---|---|---|
| IDE intelligence | TS LanguageService, Roslyn analyzers/code fixes, JetBrains intentions, rust-analyzer assists, Eclipse JDT | Navigation, refactoring, import management, quick fixes are deterministic and reliable. |
| Large-scale transformation | OpenRewrite, jscodeshift/ts-morph, Comby, Semgrep autofix, Coccinelle | AST-level multi-file changes can be safe and verifiable. |
| Scaffolding | Angular schematics, Rails generators, Yeoman/Plop/Hygen, OpenAPI codegen | Template + structured spec produces real compiling code within a domain. |
| Program synthesis | PROSE/FlashFill, Sketch, SyGuS | Works in narrow DSLs with examples/specs. |
| Automated repair | GenProg, TBar, Getafix | Compiler-error-directed fixes work for closed error classes; logic bugs without tests are weak. |
| NL → structure | NLIDB, CCG/SEMPRE, Duckling, rule matchers | Rule-based NLU is accurate inside a closed operation domain, brittle outside. |
| Spelling | SymSpell, Damerau-Levenshtein, BK-trees, Double Metaphone | Fast, accurate correction against a known vocabulary. |
| Code search | ctags, zoekt, SCIP/LSIF, stack graphs | Symbol discovery at scale is solved. |

Nobody has combined these into one instruction → plan → transform → verify loop; that integration is
Koda's novelty.

## 2. Feasibility by problem

| Problem | Feasibility | Notes |
|---|---|---|
| Understanding source code | High | The compiler does the heavy lifting. |
| Understanding instructions | Good within a bounded, composable operation space | The project's own identifiers become the lexicon. |
| Generating implementations | Mixed | Strong for structural/type-derived code and recipes; weak for novel algorithm bodies. |
| Safe modification | High | AST transforms, previews, undoable edits, diagnostic diffing. |
| Verifying correctness | Bounded by available checks | Syntax and types provable; behaviour only as far as tests cover. |

## 3. Hardest limitations

1. Synthesizing function bodies from descriptions — mitigated by composition of primitives/recipes and
   explicit stubs, never fake logic.
2. Open-vocabulary domain concepts — link to project symbols, then recipes, otherwise ask.
3. Recipe scaling — recipes must be compositions of typed primitives, not text templates.
4. Semantic verification without tests.
5. Real-word misspellings (were/where) — need context rules / confusion sets.
6. Multi-language depth — tree-sitter gives syntax only; semantics need a compiler or language server.

## 4. Technology evaluation

| Technology | Verdict |
|---|---|
| TypeScript Compiler API / LanguageService | Core of the first language adapter. |
| ts-morph | Evaluate against `ts.factory` + printer before adopting. |
| VS Code LSP bridge (`vscode.execute*Provider`) | Semantic access for later languages via installed language servers. |
| tree-sitter (`web-tree-sitter`, WASM) | Language-agnostic syntax layer (later phase). |
| Roslyn | Best for C#; requires a .NET sidecar. |
| Clang/LLVM | Via clangd/LSP. |
| ESLint API, Vitest/Jest | Verification stages. |

## 5. Language choices

- Implementation: TypeScript (ADR 0002).
- First target: TypeScript/JavaScript (ADR 0002).

## 6. NLU pipeline (planned, Phase 1)

Normalize → identifier-aware tokenize → spelling correction (SymSpell; project identifiers first,
keyboard-weighted Damerau-Levenshtein, phonetic fallback, confusion sets) → lemmatize → concept
mapping (curated lexicon/hierarchy) → shallow parse → intent scoring against operation descriptors →
entity linking to project symbols and editor context → structured intent with confidence; below
threshold, ask a concrete clarification question.

## 7. Roadmap

| Phase | Deliverable |
|---|---|
| 0 | Foundations: workspace, core skeleton, boundaries, benchmark harness, extension shell, ADRs |
| 1 | NLU core + datasets; compare approaches (exact keywords → edit distance → SymSpell/lexicon → frames → project linking) |
| 2 | TypeScript project model; read-only features (find usages, explain symbol/diagnostic) |
| 3 | Safe modification engine (changesets, preview, diagnostic diff, undo, history) |
| 4 | Generation (type-derived code, convention matching, recipes, test skeletons) |
| 5 | Compiler-guided repair, anti-pattern hints, fault localization |
| 6 | Second language via tree-sitter + LSP |
| 7 | Deterministic inline suggestions, polish |

## 8. Benchmarks (planned)

- Instruction datasets: train/dev in repo; held-out outside the repo, authored partly by the user.
- Synthetic misspelling generator plus real misspellings.
- NLU: accuracy, macro-F1, slot match, entity linking, risk–coverage (confident-but-wrong vs.
  clarification rate), spelling correction and false-correction rate on valid identifiers.
- Code: symbol precision/recall against LanguageService, compile success, new diagnostics, test pass
  rate, golden diffs, behaviour preservation.
- Performance: per-stage latency, indexing time, memory, CPU, activation time.
