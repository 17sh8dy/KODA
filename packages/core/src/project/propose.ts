/**
 * Turns a `preview` interpretation into a proposed changeset (ADR 0011). Nothing here writes: the
 * result is data the user must approve.
 */
import { validateChangeset, type ChangesetSummary } from "../changeset/validate.js";
import type { Changeset } from "../changeset/types.js";
import type { CreationDetails, PreparedRequest } from "../generate/request.js";
import { fixRequestText, type FixScope } from "../generate/fix.js";
import type { RecipeRequest } from "../generate/recipe.js";
import type { Snippet, SnippetRequest } from "../generate/snippet.js";
import type { Interpretation, SlotValue, Vocabulary } from "../nlu/types.js";
import { ERROR_CATALOG } from "./errors.js";
import type { DiagnosticInfo, Location, ProjectModel } from "./types.js";

/** Before/after compiler errors for a proposed change. */
export interface Verification {
  readonly introduced: readonly DiagnosticInfo[];
  readonly fixed: number;
  readonly unchanged: number;
}

/** What a language adapter returns for one modification: a change, or why it will not make one. */
export type ProducerResult =
  | { readonly ok: true; readonly changeset: Changeset; readonly places: number; readonly warnings: readonly string[]; readonly title?: string; readonly notes?: readonly string[] }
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

/** Which errors to fix. Positions are 1-based and project-relative. */
export interface FixRequest extends FixScope {
  readonly symbol?: string;
}

export type FixResult =
  | {
      readonly ok: true;
      readonly changeset: Changeset;
      /** Every error that is fixed, and how. */
      readonly fixed: readonly { readonly error: DiagnosticInfo; readonly how: string }[];
      /** Errors in the same scope that need a person. */
      readonly left: readonly Location[];
      readonly warnings: readonly string[];
    }
  /** Several fixes are possible and none is clearly right. */
  | { readonly ok: false; readonly error: DiagnosticInfo; readonly options: readonly string[] }
  /** The error has no fix KODA can vouch for. */
  | { readonly ok: false; readonly error: DiagnosticInfo }
  | { readonly ok: false; readonly reason: string; readonly places?: readonly Location[] };

/** The code to save: a symbol by name, or the selection. Positions are 1-based. */
export interface SaveRequest {
  readonly name: string;
  readonly symbol?: string;
  readonly file?: string;
  readonly selection?: {
    readonly start: { readonly line: number; readonly column: number };
    readonly end: { readonly line: number; readonly column: number };
    readonly text: string;
  };
}

export type SaveResult =
  /** `needs`: names from the project that the snippet uses but does not contain. */
  | { readonly ok: true; readonly snippet: Snippet; readonly needs: readonly string[] }
  | { readonly ok: false; readonly reason: string };

export interface ModifiableProject extends ProjectModel {
  /** Produces new code in the project's own style. Bodies are placeholders (ADR 0013). */
  create(request: CreateRequest): ProducerResult;
  /** Writes ready-made code: next to the objects it needs in the open file, else as a function. */
  recipe(request: RecipeRequest & { readonly currentFile?: string }): ProducerResult;
  /** Reads code from the project as a snippet. Changes nothing. */
  saveSnippet(request: SaveRequest): SaveResult;
  addSnippet(snippet: Snippet, request: Extract<SnippetRequest, { action: "add" }> & { readonly currentFile?: string; readonly cursor?: { readonly line: number; readonly column: number } }): ProducerResult;
  /** Runs `work` as if the changeset had been applied. Nothing is written. */
  within<T>(changeset: Changeset, work: () => T): T;
  /** One changeset with the effect of `first` followed by `second` (which was made after `first`). */
  combine(first: Changeset, second: Changeset, description: string): Changeset;
  /** Fixes compiler errors. Every fix has been tried in memory: its error is gone afterwards. */
  fix(request: FixRequest): FixResult;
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
  | { readonly ok: false; readonly title: string; readonly reason: string; readonly blockers: readonly Location[]; readonly options?: readonly ProposalOption[] };

/** A way to go on: `request` is what the user would type. */
export interface ProposalOption {
  readonly label: string;
  readonly request: string;
}

const no = (title: string, reason: string, blockers: readonly Location[] = []): Proposal => ({ ok: false, title, reason, blockers });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

interface ProposalContext {
  readonly details?: CreationDetails;
  readonly currentFile?: string;
  /** Which errors to fix, when the request says so by place. */
  readonly fix?: FixScope;
  /** Ready-made code to write. */
  readonly recipe?: RecipeRequest;
  /** 1-based cursor position in `currentFile`. */
  readonly cursor?: { readonly line: number; readonly column: number };
  /** The open file, when it is not in the project folder. */
  readonly outside?: { readonly file: string; readonly folder: string };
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
  if (context.recipe) return proposeRecipe(context.recipe, project, context);
  if (interpretation.decision.disposition !== "preview") return undefined;
  const writes = interpretation.steps.filter((s) => isWrite(s.operation));
  const [step] = writes;
  if (!step) return undefined;
  if (writes.length > 1) return no("One change at a time", "This asks for more than one change. Ask for them one by one so each can be reviewed.");
  const creates = CREATES[step.operation];
  const fixes = step.operation === "fix_error";
  if (!creates && !fixes && step.operation !== "rename_symbol" && step.operation !== "delete_symbol") {
    return no("Not available yet", `KODA can create, rename and delete symbols, and fix compiler errors. It cannot "${step.operation.replace(/_/g, " ")}" yet.`);
  }

  // The target may come from an earlier step ("find X and rename it").
  let slot = step.slots.target;
  while (slot?.kind === "step") {
    const from: string = slot.step;
    slot = interpretation.steps.find((s) => s.id === from)?.slots.target;
  }
  const target = slot?.kind === "symbol" || slot?.kind === "editor" ? slot.resolved : undefined;
  if (fixes) return proposeFix(slot, project, target, context);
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

function proposeRecipe(recipe: RecipeRequest, project: ModifiableProject, context: ProposalContext): Proposal {
  return proposeProduced(project.recipe({ ...recipe, ...(context.currentFile ? { currentFile: context.currentFile } : {}) }), project, "Can't write this", context.verify);
}

/** Checks a change that needs no further interpretation, and turns it into a proposal. */
export function proposeProduced(produced: ProducerResult, project: ModifiableProject, refused: string, verify = true): Proposal {
  if (!produced.ok) return no(refused, produced.reason, produced.blockers ?? []);
  const validation = validateChangeset(produced.changeset);
  if (!validation.ok) return no(refused, validation.errors[0]?.message ?? "The change is not allowed.");
  const verification = verify ? checked(project, produced.changeset) : undefined;
  return {
    ok: true,
    changeset: produced.changeset,
    title: produced.title ?? produced.changeset.description,
    ...(produced.notes ? { steps: produced.notes } : {}),
    summary: validation.summary,
    ...(verification ? { verification } : {}),
    warnings: produced.warnings,
  };
}

const MAX_LISTED = 10;

function proposeFix(slot: SlotValue | undefined, project: ModifiableProject, target: string | undefined, context: ProposalContext): Proposal {
  const { currentFile: file, cursor } = context;
  const named = slot?.kind === "editor" && slot.ref === "file" ? { where: "file" as const } : target && project.definition(target) ? { where: "symbol" as const, symbol: target } : undefined;
  const scope: FixRequest | undefined = context.fix ?? named;
  // Without a place, fixing "the" error would mean picking one.
  if (!scope) return no("Which error?", 'Click the error and ask "fix this error", or ask "fix all errors in this file".');
  if (!file && (scope.where === "here" || scope.where === "file")) {
    const { outside } = context;
    const reason = outside
      ? `The open file, ${outside.file}, is not in the folder KODA works on: ${outside.folder}. Open a file from that folder, or open the file's own folder in VS Code.`
      : "No code file is open. Open the file with the error, click the error and ask again.";
    return { ...no("Which file?", reason), options: [{ label: "Fix all errors in the project", request: "fix all errors in the project" }] } as Proposal;
  }
  const result = project.fix({ ...(file ? { file } : {}), ...(file && cursor ? cursor : {}), ...scope });

  if (result.ok) {
    const validation = validateChangeset(result.changeset);
    if (!validation.ok) return no("Can't fix this", validation.errors[0]?.message ?? "The change is not allowed.");
    const verification = context.verify === false ? undefined : checked(project, result.changeset);
    const place = (l: Location) => `${l.file}:${l.line}`;
    const [first] = result.fixed;
    const one = result.fixed.length === 1;
    const steps = one
      ? [`Compiler: ${first!.error.message.split("\n")[0]}`]
      : result.fixed.slice(0, MAX_LISTED).map((f) => `${place(f.error.location)} — ${f.how}`);
    const more = result.fixed.length - steps.length;
    return {
      ok: true,
      changeset: result.changeset,
      title: one ? `${first!.how} — ${place(first!.error.location)}` : `Fix ${plural(result.fixed.length, "problem")} in ${plural(validation.summary.files, "file")}`,
      steps: !one && more > 0 ? [...steps, `and ${more} more`] : steps,
      summary: validation.summary,
      ...(verification ? { verification } : {}),
      warnings: [
        ...result.warnings,
        ...(result.left.length > 0 ? [`${plural(result.left.length, "problem")} left that need${result.left.length === 1 ? "s" : ""} you: ${result.left.slice(0, 5).map(place).join(", ")}${result.left.length > 5 ? ", …" : ""}`] : []),
      ],
    };
  }
  if ("reason" in result) return no("Nothing to fix", result.reason, result.places ?? []);

  const { error } = result;
  if ("options" in result) {
    return { ...no("Which fix do you want?", error.message, [error.location]), options: result.options.map((label) => ({ label, request: fixRequestText(error.location, label) })) } as Proposal;
  }
  const advice = ERROR_CATALOG[error.code]?.fix.replace(/`/g, "");
  return no("No safe fix for this one", `${error.message}\n${advice ? `What usually helps: ${advice}` : "KODA only offers a fix it has checked, and found none here."}`, [error.location]);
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
  context: Pick<ProposalContext, "currentFile" | "cursor" | "outside"> = {},
): { readonly interpretations: readonly Interpretation[]; readonly proposal?: Proposal } {
  const interpretations: Interpretation[] = [];
  const steps: string[] = [];
  let changes = 0;
  const warnings = new Set<string>();
  let all: Changeset | undefined;
  for (const request of requests) {
    const run = () => {
      const interpretation = interpret(request.text, project.vocabulary());
      return { interpretation, proposal: proposeChange(interpretation, project, isWrite, { ...context, details: request.details, ...(request.fix ? { fix: request.fix } : {}), ...(request.recipe ? { recipe: request.recipe } : {}), verify: false }) };
    };
    const { interpretation, proposal } = all ? project.within(all, run) : run();
    // A question about one step is a question about the request: nothing is proposed.
    if (!proposal) return { interpretations: [interpretation] };
    interpretations.push(interpretation);
    if (!proposal.ok) return { interpretations, proposal };
    steps.push(proposal.title, ...(proposal.steps ?? []));
    changes++;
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
      title: `${changes} changes in ${plural(validation.summary.files, "file")}`,
      steps,
      summary: validation.summary,
      ...(verification ? { verification } : {}),
      warnings: [...warnings],
    },
  };
}
