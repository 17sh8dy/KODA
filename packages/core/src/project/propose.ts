/**
 * Turns a `preview` interpretation into a proposed changeset (ADR 0011). Nothing here writes: the
 * result is data the user must approve.
 */
import { validateChangeset, type ChangesetSummary } from "../changeset/validate.js";
import type { Changeset } from "../changeset/types.js";
import type { CreationDetails, PreparedRequest } from "../generate/request.js";
import type { Interpretation, Vocabulary } from "../nlu/types.js";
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

/** What to create. Text fields are source code as the user typed it; the adapter checks them. */
export interface CreateRequest extends CreationDetails {
  readonly kind: "class" | "interface" | "enum" | "function" | "method" | "field" | "tests";
  readonly name: string;
  /** The class or interface that gets the method or field, or the symbol to test. */
  readonly target?: string;
  /** What it is for, used as its documentation. */
  readonly purpose?: string;
  /** Project-relative file open in the editor. */
  readonly currentFile?: string;
}

export interface ModifiableProject extends ProjectModel {
  /** Produces new code in the project's own style. Bodies are placeholders (ADR 0013). */
  create(request: CreateRequest): ProducerResult;
  /** Runs `work` as if the changeset had been applied. Nothing is written. */
  within<T>(changeset: Changeset, work: () => T): T;
  /** One changeset with the effect of `first` followed by `second` (which was made after `first`). */
  combine(first: Changeset, second: Changeset, description: string): Changeset;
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
      /** The individual changes, when there are several. */
      readonly steps?: readonly string[];
      readonly summary: ChangesetSummary;
      /** Undefined when verification failed: the change is then "not verified". */
      readonly verification?: Verification;
      readonly warnings: readonly string[];
    }
  | { readonly ok: false; readonly title: string; readonly reason: string; readonly blockers: readonly Location[] };

const no = (title: string, reason: string, blockers: readonly Location[] = []): Proposal => ({ ok: false, title, reason, blockers });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

interface ProposalContext {
  readonly details?: CreationDetails;
  readonly currentFile?: string;
  /** False when the caller checks the result itself. */
  readonly verify?: boolean;
}

const CREATES: Readonly<Record<string, CreateRequest["kind"]>> = {
  create_class: "class",
  create_interface: "interface",
  create_enum: "enum",
  create_function: "function",
  add_method: "method",
  add_field: "field",
  generate_tests: "tests",
};

const EXAMPLES: Readonly<Record<CreateRequest["kind"], string>> = {
  class: "create a class called Inventory",
  interface: "create an interface called Damageable",
  enum: "create an enum called Color with Red, Green and Blue",
  tests: "write tests for formatScore",
  function: "create a function called formatScore",
  method: "add a method called reload to Player",
  field: "add a field armor: number to Player",
};

/**
 * Returns the proposal for the single code-changing step of a `preview` interpretation, or
 * `undefined` for any other decision.
 */
export function proposeChange(
  interpretation: Interpretation,
  project: ModifiableProject,
  isWrite: (operation: string) => boolean,
  context: ProposalContext = {},
): Proposal | undefined {
  if (interpretation.decision.disposition !== "preview") return undefined;
  const writes = interpretation.steps.filter((s) => isWrite(s.operation));
  const [step] = writes;
  if (!step) return undefined;
  if (writes.length > 1) return no("One change at a time", "This asks for more than one change. Ask for them one by one so each can be reviewed.");
  const creates = CREATES[step.operation];
  if (!creates && step.operation !== "rename_symbol" && step.operation !== "delete_symbol") {
    return no("Not available yet", `KODA can create, rename and delete symbols. It cannot "${step.operation.replace(/_/g, " ")}" yet.`);
  }

  // The target may come from an earlier step ("find X and rename it").
  let slot = step.slots.target;
  while (slot?.kind === "step") {
    const from: string = slot.step;
    slot = interpretation.steps.find((s) => s.id === from)?.slots.target;
  }
  const target = slot?.kind === "symbol" || slot?.kind === "editor" ? slot.resolved : undefined;
  const needsTarget = !creates || creates === "method" || creates === "field" || creates === "tests";
  if (needsTarget && (!target || !project.definition(target))) return no("Not found", `I couldn't find ${target ? `\`${target}\`` : "that symbol"} in this project.`);

  if (creates) return proposeCreation(creates, step.slots, project, target, context);
  if (!target) return undefined;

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

function proposeCreation(
  kind: CreateRequest["kind"],
  slots: Interpretation["steps"][number]["slots"],
  project: ModifiableProject,
  target: string | undefined,
  context: ProposalContext,
): Proposal {
  const textOf = (name: string) => {
    const slot = slots[name];
    return slot?.kind === "text" ? slot.text.trim() : "";
  };
  const name = kind === "tests" ? target! : (context.details?.name ?? textOf("name"));
  if (!name) return no("Name needed", `Say what to call the ${kind}, e.g. "${EXAMPLES[kind]}". KODA writes the outline; the logic inside is yours.`);
  const purpose = textOf("purpose");
  const member = kind === "method" || kind === "field";
  const label = kind === "tests" ? `tests for ${target}` : member ? `${kind} ${target}.${name}` : `${kind} ${name}`;
  const refused = (reason: string, blockers: readonly Location[] = []) => no(`Can't create ${label}`, reason, blockers);

  const produced = project.create({
    ...context.details,
    kind,
    name,
    ...((member || kind === "tests") && target ? { target } : {}),
    ...(purpose ? { purpose } : {}),
    ...(context.currentFile ? { currentFile: context.currentFile } : {}),
  });
  if (!produced.ok) return refused(produced.reason, produced.blockers);
  const validation = validateChangeset(produced.changeset);
  if (!validation.ok) return refused(validation.errors[0]?.message ?? "The change is not allowed.");

  const verification = context.verify === false ? undefined : checked(project, produced.changeset);
  return {
    ok: true,
    changeset: produced.changeset,
    title: `${member ? "Add" : "Create"} ${label} in ${validation.summary.paths.join(", ")}`,
    summary: validation.summary,
    ...(verification ? { verification } : {}),
    warnings: produced.warnings,
  };
}

function checked(project: ModifiableProject, changeset: Changeset): Verification | undefined {
  try {
    return project.verify(changeset);
  } catch {
    return undefined;
  }
}

/**
 * Proposes several creations as one change. Each step sees the project as the steps before it left
 * it, so a method can be added to a class created in the same request.
 */
export function proposeSequence(
  requests: readonly PreparedRequest[],
  interpret: (text: string, vocabulary: Vocabulary) => Interpretation,
  project: ModifiableProject,
  isWrite: (operation: string) => boolean,
  context: { readonly currentFile?: string } = {},
): { readonly interpretations: readonly Interpretation[]; readonly proposal?: Proposal } {
  const interpretations: Interpretation[] = [];
  const steps: string[] = [];
  const warnings = new Set<string>();
  let all: Changeset | undefined;
  for (const request of requests) {
    const run = () => {
      const interpretation = interpret(request.text, project.vocabulary());
      return { interpretation, proposal: proposeChange(interpretation, project, isWrite, { ...context, details: request.details, verify: false }) };
    };
    const { interpretation, proposal } = all ? project.within(all, run) : run();
    // A question about one step is a question about the request: nothing is proposed.
    if (!proposal) return { interpretations: [interpretation] };
    interpretations.push(interpretation);
    if (!proposal.ok) return { interpretations, proposal };
    steps.push(proposal.title);
    for (const warning of proposal.warnings) warnings.add(warning);
    all = all ? project.combine(all, proposal.changeset, "Several changes") : proposal.changeset;
  }
  if (!all) return { interpretations };
  const validation = validateChangeset(all);
  if (!validation.ok) return { interpretations, proposal: no("Can't make these changes", validation.errors[0]?.message ?? "The change is not allowed.") };
  const verification = checked(project, all);
  return {
    interpretations,
    proposal: {
      ok: true,
      changeset: all,
      title: `${steps.length} changes in ${plural(validation.summary.files, "file")}`,
      steps,
      summary: validation.summary,
      ...(verification ? { verification } : {}),
      warnings: [...warnings],
    },
  };
}
