/** Turns an Interpretation into plain display strings for the sidebar. Pure: no vscode import. */
import type { Interpretation, SlotValue } from "@koda/core";

export interface InterpretationView {
  readonly text: string;
  readonly disposition: string;
  /** One-line headline, e.g. "Preview needed — I would: create a class". */
  readonly headline: string;
  readonly steps: readonly { readonly operation: string; readonly slots: readonly string[] }[];
  readonly confidence: string;
  readonly corrections: readonly string[];
  readonly question?: string;
  readonly choices: readonly string[];
  readonly note: string;
}

const HEADLINES: Record<string, string> = {
  execute: "Understood (read-only)",
  preview: "Understood — would need your approval to change code",
  clarify: "I need more information",
  refuse: "That's outside what I can do",
};

function describeSlot(name: string, slot: SlotValue): string {
  switch (slot.kind) {
    case "text":
      return `${name}: ${slot.text}`;
    case "symbol":
      return `${name}: ${slot.resolved ?? `"${slot.text}"`}${slot.resolved ? "" : " (not resolved)"}`;
    case "editor":
      return `${name}: ${slot.resolved ?? `the current ${slot.ref}`}`;
    case "step":
      return `${name}: result of ${slot.step}`;
  }
}

export function toView(r: Interpretation): InterpretationView {
  return {
    text: r.text,
    disposition: r.decision.disposition,
    headline: HEADLINES[r.decision.disposition] ?? r.decision.disposition,
    steps: r.steps.map((s) => ({
      operation: `${s.id}: ${s.operation.replace(/_/g, " ")}`,
      slots: Object.entries(s.slots).map(([name, slot]) => describeSlot(name, slot)),
    })),
    confidence: `confidence ${Math.round(r.confidence * 100)}%, margin ${Math.round(r.margin * 100)}%`,
    corrections: r.corrections.map((c) => `${c.from} → ${c.to}`),
    ...(r.clarification ? { question: r.clarification.question } : {}),
    choices: r.clarification?.choices ?? [],
    note: "Phase 1: Koda shows what it understood. It does not read or change your code yet.",
  };
}
