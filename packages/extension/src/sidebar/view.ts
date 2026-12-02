/** Turns interpretations and results into plain display data for the sidebar. Pure: no vscode import. */
import type { Interpretation, SlotValue, StepResult } from "@koda/core";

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

export interface LocationView {
  readonly label: string;
  readonly preview: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
}

export interface ResultView {
  readonly title: string;
  readonly lines: readonly string[];
  readonly locations: readonly LocationView[];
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

export function toView(r: Interpretation, projectLoaded = false): InterpretationView {
  const note =
    r.decision.disposition === "preview"
      ? "Koda does not change code yet — changes arrive in Phase 3."
      : projectLoaded
        ? "Answers come from the TypeScript compiler's view of this workspace."
        : "No TypeScript workspace is open, so Koda can only show what it understood.";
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
    note,
  };
}

/** Plain, clickable views of executed results. */
export function toResultViews(results: readonly StepResult[]): ResultView[] {
  return results.map((r) => {
    switch (r.kind) {
      case "locations":
        return {
          title: r.title,
          lines: [],
          locations: r.locations.map((l) => ({ label: `${l.file}:${l.line}`, preview: l.preview ?? "", file: l.file, line: l.line, column: l.column })),
        };
      case "explanation":
        return { title: r.title, lines: r.lines.map((l) => l.replace(/`/g, "")), locations: [] };
      case "diagnostics":
        return {
          title: r.title,
          lines: r.items.flatMap((d) => [
            `${d.title} — ${d.location.file}:${d.location.line}`,
            `Compiler: ${d.compilerMessage}`,
            ...(d.explanation ? [`Why: ${d.explanation.replace(/`/g, "")}`] : []),
            ...(d.fix ? [`Fix: ${d.fix.replace(/`/g, "")}`] : []),
          ]),
          locations: r.items.map((d) => ({ label: `${d.location.file}:${d.location.line}`, preview: d.title, file: d.location.file, line: d.location.line, column: d.location.column })),
        };
      case "message":
        return { title: r.title, lines: [r.message], locations: [] };
    }
  });
}
