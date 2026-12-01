import type { Plan } from "../plan/types.js";
import type { Decision } from "../policy/policy.js";

/** Kinds of project symbols. Phase 2 extracts these from real code; Phase 1 uses fixtures. */
export type SymbolKind = "class" | "interface" | "function" | "method" | "field" | "variable" | "type" | "file";

export interface SymbolEntry {
  readonly name: string;
  readonly kind: SymbolKind;
  /** Enclosing class/module name, for members. */
  readonly container?: string;
  readonly file?: string;
}

export interface Vocabulary {
  readonly id: string;
  readonly symbols: readonly SymbolEntry[];
}

/** What the editor tells Koda about the user's focus. */
export interface EditorContext {
  /** Qualified name of the symbol at the cursor/selection, e.g. "PlayerController.update". */
  readonly selection?: string;
  readonly file?: string;
}

export interface Correction {
  readonly from: string;
  readonly to: string;
  /** Weighted edit cost; 0 for confusion-set or phonetic substitutions decided by rule. */
  readonly cost: number;
  readonly source: "edit" | "confusion" | "phonetic" | "project";
}

export interface SymbolCandidate {
  /** Qualified name: Container.member or Name. */
  readonly qualifiedName: string;
  readonly kind: SymbolKind;
  readonly score: number;
}

/** A slot value in an interpreted step. */
export type SlotValue =
  | { readonly kind: "text"; readonly text: string }
  | {
      readonly kind: "symbol";
      /** The words the user used. */
      readonly text: string;
      /** Ranked matches in the project vocabulary (empty without linking). */
      readonly candidates: readonly SymbolCandidate[];
      /** Set when exactly one candidate is clearly best. */
      readonly resolved?: string;
    }
  | { readonly kind: "editor"; readonly ref: "selection" | "file"; readonly resolved?: string }
  | { readonly kind: "step"; readonly step: string; readonly output: string };

export interface InterpretedStep {
  readonly id: string;
  readonly operation: string;
  readonly slots: Readonly<Record<string, SlotValue>>;
  /** Score of this step's operation in [0, 1], and its margin over the runner-up operation. */
  readonly score: number;
  readonly margin: number;
  readonly runnerUp?: string;
}

export interface Clarification {
  readonly question: string;
  readonly choices: readonly string[];
}

export interface Interpretation {
  readonly text: string;
  readonly steps: readonly InterpretedStep[];
  /** True when the request is outside what Koda handles at all. */
  readonly unsupported: boolean;
  readonly confidence: number;
  readonly margin: number;
  readonly corrections: readonly Correction[];
  /** Required slots that could not be resolved, as "stepId.slot". */
  readonly unresolved: readonly string[];
  readonly plan?: Plan;
  readonly decision: Decision;
  readonly clarification?: Clarification;
  /** Human-readable record of each stage, for debugging and explanations. */
  readonly trace: readonly string[];
}
