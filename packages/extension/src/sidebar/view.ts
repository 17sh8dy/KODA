/** Turns interpretations and results into plain display data for the sidebar. Pure: no vscode import. */
import type { Interpretation, Proposal, SlotValue, StepResult } from "@koda/core";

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
  /** The request to send when the choice at the same index is clicked ("" if not clickable). */
  readonly retries: readonly string[];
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
  preview: "Understood — changes need your approval",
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
      ? "Nothing is written until you review the change and press Apply."
      : projectLoaded
        ? "Answers come from the TypeScript compiler's view of this workspace."
        : "No project is open, so KODA can only show what it understood.";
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
    retries: (r.clarification?.choices ?? []).map((choice) => retryWith(r, choice)),
    note: r.clarification && isDeadEnd(r) ? "If clicking a choice isn't offered, click that symbol in your code and ask again using \"this\"." : note,
  };
}

/** True when a choice cannot be picked by rewording the request. */
function isDeadEnd(r: Interpretation): boolean {
  return (r.clarification?.choices ?? []).some((c) => isSymbolChoice(r, c) && retryWith(r, c) === "");
}

const isSymbolChoice = (r: Interpretation, choice: string) =>
  r.steps.some((s) => Object.values(s.slots).some((slot) => slot.kind === "symbol" && slot.candidates.some((c) => c.qualifiedName === choice)));

/** The original request with the ambiguous words replaced by the chosen symbol. */
function retryWith(r: Interpretation, choice: string): string {
  for (const step of r.steps) {
    for (const slot of Object.values(step.slots)) {
      if (slot.kind !== "symbol" || slot.resolved || !slot.candidates.some((c) => c.qualifiedName === choice)) continue;
      const at = r.text.toLowerCase().indexOf(slot.text.toLowerCase());
      if (at < 0) continue;
      const retry = r.text.slice(0, at) + choice + r.text.slice(at + slot.text.length);
      // Sending the same words again would only repeat the question.
      if (retry !== r.text) return retry;
    }
  }
  return "";
}

export interface ProposalView {
  readonly id: string;
  readonly ok: boolean;
  readonly title: string;
  readonly lines: readonly string[];
  readonly files: readonly { readonly path: string; readonly edits: number; readonly created?: boolean }[];
  /** The user must open the file list before Apply is enabled. */
  readonly expandFirst: boolean;
  readonly locations: readonly LocationView[];
  /** Ways to go on, as requests to send when clicked. */
  readonly options: readonly { readonly label: string; readonly request: string }[];
}

const toLocationView = (l: { file: string; line: number; column: number; preview?: string }): LocationView => ({
  label: `${l.file}:${l.line}`,
  preview: l.preview ?? "",
  file: l.file,
  line: l.line,
  column: l.column,
});

export function toProposalView(id: string, p: Proposal): ProposalView {
  if (!p.ok) return { id, ok: false, title: p.title, lines: p.reason.split("\n"), files: [], expandFirst: false, locations: p.blockers.slice(0, 50).map(toLocationView), options: p.options ?? [] };
  const v = p.verification;
  const check = !v
    ? "⚠ Not verified: the compiler check did not finish."
    : v.introduced.length > 0
      ? `⚠ Introduces ${v.introduced.length} new compiler error(s).`
      : `✓ Compiler check: no new errors${v.fixed ? `, ${v.fixed} fixed` : ""}${v.unchanged ? ` (${v.unchanged} existing)` : ""}.`;
  return {
    id,
    ok: true,
    title: p.title,
    lines: [...(p.steps ?? []), check, ...(v?.introduced.slice(0, 10).map((d) => `${d.location.file}:${d.location.line} ${d.message}`) ?? []), ...p.warnings.map((w) => `⚠ ${w}`)],
    files: p.changeset.operations.map((op) => ({ path: op.kind === "move" ? op.from : op.path, edits: op.kind === "edit" ? op.edits.length : 1, ...(op.kind === "create" ? { created: true } : {}) })),
    expandFirst: p.summary.requiresExpansion,
    locations: [],
    options: [],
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
