/**
 * Executes read-only interpretations against a project model (Phase 2). Writes are never
 * executed: the policy gives them `preview`, and this function only runs `execute` decisions.
 */
import type { Interpretation, SlotValue } from "../nlu/types.js";
import { explainDiagnostic, type DiagnosticExplanation } from "./errors.js";
import { explainSymbol } from "./explain.js";
import type { Location, ProjectModel } from "./types.js";

export interface CursorContext {
  /** Project-relative file of the active editor. */
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
}

export type StepResult =
  | { readonly step: string; readonly kind: "locations"; readonly title: string; readonly locations: readonly Location[] }
  | { readonly step: string; readonly kind: "explanation"; readonly title: string; readonly lines: readonly string[] }
  | { readonly step: string; readonly kind: "diagnostics"; readonly title: string; readonly items: readonly DiagnosticExplanation[] }
  | { readonly step: string; readonly kind: "message"; readonly title: string; readonly message: string };

const MAX_LOCATIONS = 200;
const MAX_DIAGNOSTICS = 20;

/** Runs every step of a read-only interpretation whose decision is `execute`; otherwise returns []. Changes go through `proposeChange`. */
export function executeReadOnly(interpretation: Interpretation, model: ProjectModel, cursor: CursorContext = {}): StepResult[] {
  if (interpretation.decision.disposition !== "execute") return [];
  const results: StepResult[] = [];
  const targets = new Map<string, string>();

  const symbolOf = (slot: SlotValue | undefined): string | undefined => {
    if (!slot) return undefined;
    if (slot.kind === "symbol") return slot.resolved;
    if (slot.kind === "editor") return slot.ref === "selection" ? slot.resolved : undefined;
    if (slot.kind === "step") return targets.get(slot.step);
    return undefined;
  };

  for (const step of interpretation.steps) {
    const slot = step.slots.target;
    const target = symbolOf(slot);
    if (target) targets.set(step.id, target);
    const missing = (what: string): StepResult => ({ step: step.id, kind: "message", title: "Not found", message: `I couldn't find ${what} in this project.` });

    switch (step.operation) {
      case "find_usages": {
        if (!target || !model.definition(target)) {
          results.push(missing(target ? `\`${target}\`` : "that symbol"));
          break;
        }
        const refs = model.references(target);
        results.push({
          step: step.id,
          kind: "locations",
          title: refs.length === 0 ? `\`${target}\` is not used anywhere` : `${refs.length} usage${refs.length === 1 ? "" : "s"} of \`${target}\``,
          locations: refs.slice(0, MAX_LOCATIONS),
        });
        break;
      }
      case "find_definition": {
        const loc = target ? model.definition(target) : undefined;
        results.push(loc ? { step: step.id, kind: "locations", title: `Definition of \`${target}\``, locations: [loc] } : missing(target ? `\`${target}\`` : "that symbol"));
        break;
      }
      case "explain_code": {
        const facts = target ? model.facts(target) : undefined;
        if (!facts) {
          results.push(missing(target ? `\`${target}\`` : "that symbol"));
          break;
        }
        const explanation = explainSymbol(facts);
        results.push({ step: step.id, kind: "explanation", title: explanation.title, lines: explanation.lines });
        break;
      }
      case "explain_error": {
        let diagnostics;
        let scope: string;
        // "this error": the problem at the cursor line, if there is one.
        const atCursor =
          slot?.kind === "editor" && cursor.file && cursor.line !== undefined
            ? model.diagnostics(cursor.file).filter((d) => d.location.line === cursor.line)
            : [];
        if (atCursor.length > 0) {
          diagnostics = atCursor;
          scope = `on line ${cursor.line}`;
        } else if (target) {
          const def = model.definition(target);
          diagnostics = def ? model.diagnostics(def.file).filter((d) => model.symbolAt(d.location.file, d.location.line, d.location.column) === target) : [];
          scope = `in \`${target}\``;
        } else if (cursor.file) {
          const inFile = model.diagnostics(cursor.file);
          const atLine = cursor.line === undefined ? [] : inFile.filter((d) => d.location.line === cursor.line);
          diagnostics = atLine.length > 0 ? atLine : inFile;
          scope = atLine.length > 0 ? `on line ${cursor.line}` : `in ${cursor.file}`;
        } else {
          diagnostics = model.diagnostics();
          scope = "in the project";
        }
        results.push(
          diagnostics.length === 0
            ? { step: step.id, kind: "message", title: "No problems found", message: `The compiler reports no problems ${scope}.` }
            : {
                step: step.id,
                kind: "diagnostics",
                title: `${diagnostics.length} problem${diagnostics.length === 1 ? "" : "s"} ${scope}`,
                items: diagnostics.slice(0, MAX_DIAGNOSTICS).map(explainDiagnostic),
              },
        );
        break;
      }
      default:
        results.push({ step: step.id, kind: "message", title: "Not available yet", message: `"${step.operation}" changes code and needs your approval.` });
    }
  }
  return results;
}
