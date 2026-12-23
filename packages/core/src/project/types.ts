/**
 * The project model (ADR 0010): what Koda knows about the user's code. Defined in core as plain
 * interfaces; implemented by language adapters (e.g. @koda/lang-ts). Synchronous by design — it
 * runs inside the analysis worker, never on the editor's main thread.
 */
import type { SymbolKind, Vocabulary } from "../nlu/types.js";

/** 1-based line and column; `file` is relative to the project root with forward slashes. */
export interface Location {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  /** The source line, trimmed, for display. */
  readonly preview?: string;
}

export interface ParameterInfo {
  readonly name: string;
  readonly type: string;
  readonly optional: boolean;
}

/** Compiler-derived facts about one symbol. Every field comes from the type checker or the syntax tree. */
export interface SymbolFacts {
  readonly qualifiedName: string;
  readonly kind: SymbolKind;
  readonly location: Location;
  readonly exported: boolean;
  /** Declared type for fields and variables; full signature for functions and methods. */
  readonly signature?: string;
  readonly parameters: readonly ParameterInfo[];
  readonly returnType?: string;
  readonly isAsync: boolean;
  readonly doc?: string;
  /** Class/interface members, by name. */
  readonly members: readonly string[];
  readonly extends: readonly string[];
  readonly implements: readonly string[];
  /** Project symbols this symbol's body calls (qualified names, sorted). */
  readonly calls: readonly string[];
  /** Project symbols whose bodies call this symbol (qualified names), or the file for top-level code; sorted. */
  readonly callers: readonly string[];
  /** Project fields this symbol's body assigns to (qualified names, sorted). */
  readonly writes: readonly string[];
}

export interface DiagnosticInfo {
  readonly code: number;
  readonly category: "error" | "warning" | "suggestion";
  readonly message: string;
  readonly location: Location;
}

export interface Conventions {
  readonly files: number;
  readonly quotes: "single" | "double" | "unknown";
  readonly semicolons: "always" | "never" | "mixed" | "unknown";
  readonly indentation: "tabs" | "2 spaces" | "4 spaces" | "unknown";
  readonly classNames: "PascalCase" | "mixed" | "unknown";
  readonly functionNames: "camelCase" | "mixed" | "unknown";
  readonly testFramework: "vitest" | "jest" | "mocha" | "node:test" | "none";
}

export interface ProjectModel {
  /** All project symbols (top-level declarations and class/interface members). */
  vocabulary(): Vocabulary;
  definition(qualifiedName: string): Location | undefined;
  /** Usages of a symbol, excluding its declaration; sorted by file, line, column. */
  references(qualifiedName: string): readonly Location[];
  facts(qualifiedName: string): SymbolFacts | undefined;
  /** Diagnostics for one file, or the whole project. Sorted by file, line, column. */
  diagnostics(file?: string): readonly DiagnosticInfo[];
  /** Qualified name of the innermost declared symbol at a position, if any. */
  symbolAt(file: string, line: number, column: number): string | undefined;
  conventions(): Conventions;
}
