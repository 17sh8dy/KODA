# ADR 0002 — TypeScript implementation; TypeScript/JavaScript as first target

- Status: Accepted (2026-11-30)

## Decision

- Koda is written in **TypeScript**.
- The first supported target language is **TypeScript/JavaScript**.
- Compiler: **`typescript` 6.0.x** (pinned exactly). TypeScript 7.x (the native port) does not ship
  the in-process JavaScript Compiler API (`main` entry), which Phase 2 relies on for symbol
  resolution, type checking and code fixes. Revisit when 7.x offers an equivalent API.

## Rationale

- The VS Code extension host runs JavaScript: one toolchain, no IPC for the first target.
- The TypeScript Compiler API/LanguageService provides type checking, references, rename,
  code fixes and refactors in-process — deterministic intelligence Koda can build on.
- Fast verification loop (`tsc`), easily detected test runners, abundant fixture projects.
- Other languages come later through tree-sitter (syntax) and language servers (semantics);
  C# via Roslyn is the likely second language.

## Alternatives considered

- **Rust core**: faster, but premature; no benchmark shows TypeScript is too slow. Hot paths can
  move to Rust→WASM later if measurements demand it.
- **C#/Roslyn first**: excellent semantics, but needs a sidecar process, and Unity verification
  (build/test) is awkward outside the Unity editor.
