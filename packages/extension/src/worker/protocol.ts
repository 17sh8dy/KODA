/** Messages between the extension host (main thread) and the analysis worker. Plain data only. */
import type { Proposal, SaveRequest, Snippet } from "@koda/core";
import type { ResultView } from "../sidebar/view.js";
import type { InterpretationView } from "../sidebar/view.js";

export interface CursorInfo {
  /** Absolute path of the active editor's file. */
  readonly file: string;
  /** 1-based. */
  readonly line: number;
  readonly column: number;
  readonly selectedText?: string;
  /** The whole selection, exactly as in the editor. */
  readonly selection?: NonNullable<SaveRequest["selection"]>;
}

export type WorkerRequest =
  | { readonly id: number; readonly type: "init"; readonly root?: string }
  | { readonly id: number; readonly type: "interpret"; readonly text: string; readonly cursor?: CursorInfo; readonly snippets?: readonly Snippet[] }
  | { readonly id: number; readonly type: "filesChanged"; readonly files: readonly string[] };

export interface InitResult {
  readonly files: number;
  readonly symbols: number;
  readonly indexMs: number;
}

export interface InterpretResult {
  readonly view: InterpretationView;
  readonly results: readonly ResultView[];
  readonly proposal?: Proposal;
  /** What to do with the user's snippets before answering. */
  readonly store?: { readonly save: Snippet } | { readonly delete: string };
  /** The answer does not depend on the project's files. */
  readonly anyFiles?: boolean;
}

export type WorkerMessage =
  | { readonly id: number; readonly ok: true; readonly result: unknown }
  | { readonly id: number; readonly ok: false; readonly error: string }
  | { readonly type: "status"; readonly text: string };
