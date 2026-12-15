/**
 * Turns a `preview` interpretation into a proposed changeset (ADR 0011). Nothing here writes: the
 * result is data the user must approve.
 */
import { validateChangeset, type ChangesetSummary } from "../changeset/validate.js";
import type { Changeset } from "../changeset/types.js";
import type { Interpretation } from "../nlu/types.js";
import type { DiagnosticInfo, Location, ProjectModel } from "./types.js";

/** Before/after compiler errors for a proposed change. */
export interface Verification {
  readonly introduced: readonly DiagnosticInfo[];
  readonly fixed: number;
  readonly unchanged: number;
}

/** What a language adapter returns for one modification: a change, or why it will not make one. */
export type ProducerResult =
  | { readonly ok: true; readonly changeset: Changeset; readonly places: number; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly reason: string; readonly blockers?: readonly Location[] };

export interface ModifiableProject extends ProjectModel {
  rename(qualifiedName: string, newName: string): ProducerResult;
  remove(qualifiedName: string): ProducerResult;
  /** Checks a changeset on an in-memory copy of the project. `renamed` lets old messages match. */
  verify(changeset: Changeset, renamed?: { readonly from: string; readonly to: string }): Verification;
}

export type Proposal =
  | {
      readonly ok: true;
      readonly changeset: Changeset;
      /** The resolved target in plain words, so a misread target is visible before approval. */
      readonly title: string;
      readonly summary: ChangesetSummary;
      /** Undefined when verification failed: the change is then "not verified". */
      readonly verification?: Verification;
      readonly warnings: readonly string[];
    }
  | { readonly ok: false; readonly title: string; readonly reason: string; readonly blockers: readonly Location[] };

const no = (title: string, reason: string, blockers: readonly Location[] = []): Proposal => ({ ok: false, title, reason, blockers });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Returns the proposal for the single code-changing step of a `preview` interpretation, or
 * `undefined` for any other decision.
 */
export function proposeChange(
  interpretation: Interpretation,
  project: ModifiableProject,
  isWrite: (operation: string) => boolean,
): Proposal | undefined {
  if (interpretation.decision.disposition !== "preview") return undefined;
  const writes = interpretation.steps.filter((s) => isWrite(s.operation));
  const [step] = writes;
  if (!step) return undefined;
  if (writes.length > 1) return no("One change at a time", "This asks for more than one change. Ask for them one by one so each can be reviewed.");
  if (step.operation !== "rename_symbol" && step.operation !== "delete_symbol") {
    return no("Not available yet", `KODA can rename and delete symbols. It cannot "${step.operation.replace(/_/g, " ")}" yet.`);
  }

  // The target may come from an earlier step ("find X and rename it").
  let slot = step.slots.target;
  while (slot?.kind === "step") {
    const from: string = slot.step;
    slot = interpretation.steps.find((s) => s.id === from)?.slots.target;
  }
  const target = slot?.kind === "symbol" || slot?.kind === "editor" ? slot.resolved : undefined;
  if (!target || !project.definition(target)) return no("Not found", `I couldn't find ${target ? `\`${target}\`` : "that symbol"} in this project.`);

  const rename = step.operation === "rename_symbol";
  const newSlot = step.slots.newName;
  const newName = newSlot?.kind === "text" ? newSlot.text.trim() : newSlot?.kind === "symbol" ? newSlot.text.trim() : "";
  if (rename && !newName) return no("New name needed", "Say what the new name should be, e.g. \"rename speed to moveSpeed\".");

  const action = rename ? `Rename ${target} to ${newName}` : `Delete ${target}`;
  const produced = rename ? project.rename(target, newName) : project.remove(target);
  if (!produced.ok) return no(`Can't ${action.charAt(0).toLowerCase()}${action.slice(1)}`, produced.reason, produced.blockers ?? []);

  const validation = validateChangeset(produced.changeset);
  if (!validation.ok) return no(`Can't ${action.charAt(0).toLowerCase()}${action.slice(1)}`, validation.errors[0]?.message ?? "The change is not allowed.");

  let verification: Verification | undefined;
  try {
    const oldName = target.slice(target.lastIndexOf(".") + 1);
    verification = project.verify(produced.changeset, rename ? { from: oldName, to: newName } : undefined);
  } catch {
    verification = undefined;
  }
  const title = `${action} — ${plural(produced.places, "place")} in ${plural(validation.summary.files, "file")}`;
  // Deleting is only offered when it is known not to break anything.
  if (!rename && (!verification || verification.introduced.length > 0)) {
    return no(
      `Can't delete ${target}`,
      verification ? "Deleting it would introduce compiler errors." : "I couldn't check that deleting it is safe.",
      verification?.introduced.map((d) => d.location) ?? [],
    );
  }
  return {
    ok: true,
    changeset: produced.changeset,
    title,
    summary: validation.summary,
    ...(verification ? { verification } : {}),
    warnings: produced.warnings,
  };
}
