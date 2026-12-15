import { sha256Hex } from "./hash.js";
import { pathKey, DEFAULT_CHANGESET_POLICY, type ChangesetPolicy } from "./paths.js";
import { validateChangeset, type ChangesetError } from "./validate.js";
import type { Changeset, FileChange, FileOperation, FileSet, TextEdit } from "./types.js";

export type ApplyErrorCode =
  | "invalid_changeset"
  | "missing_file"
  | "stale_base"
  | "already_exists"
  | "edit_out_of_range";

export interface ApplyError {
  readonly code: ApplyErrorCode;
  readonly path?: string;
  readonly message: string;
  /** Present for `invalid_changeset`: the validation errors. */
  readonly details?: readonly ChangesetError[];
}

export type ApplyResult =
  | {
      readonly ok: true;
      /** The complete file set after the change. The input is never modified. */
      readonly files: Map<string, string>;
      /** One entry per affected path, in changeset order (a move yields a delete and a create). */
      readonly changes: readonly FileChange[];
    }
  | { readonly ok: false; readonly error: ApplyError };

export type InvertResult =
  | { readonly ok: true; readonly inverse: Changeset }
  | { readonly ok: false; readonly error: ApplyError };

/** Applies edits (already validated as sorted and non-overlapping) to `content`; undefined if out of range. */
function applyEdits(content: string, edits: readonly TextEdit[]): string | undefined {
  let out = "";
  let cursor = 0;
  for (const edit of edits) {
    if (edit.end > content.length) return undefined;
    out += content.slice(cursor, edit.start) + edit.newText;
    cursor = edit.end;
  }
  return out + content.slice(cursor);
}

const fail = (error: ApplyError): { ok: false; error: ApplyError } => ({ ok: false, error });

/**
 * Applies a changeset to `files` in memory. All-or-nothing: any problem returns an error and no
 * result. Every operation is checked against the *original* `files` (operations do not see each
 * other's effects), which is why paths may appear only once (see `validateChangeset`).
 */
export function applyChangeset(
  changeset: Changeset,
  files: FileSet,
  policy: ChangesetPolicy = DEFAULT_CHANGESET_POLICY,
): ApplyResult {
  const validation = validateChangeset(changeset, policy);
  if (!validation.ok) {
    return fail({
      code: "invalid_changeset",
      message: validation.errors[0]?.message ?? "The change is not valid.",
      details: validation.errors,
    });
  }

  const existing = new Set<string>();
  for (const path of files.keys()) existing.add(pathKey(path));

  const next = new Map(files);
  const changes: FileChange[] = [];

  const requireBase = (path: string, baseHash: string): string | ApplyError => {
    const content = files.get(path);
    if (content === undefined) return { code: "missing_file", path, message: `"${path}" no longer exists.` };
    if (sha256Hex(content) !== baseHash) {
      return { code: "stale_base", path, message: `"${path}" changed after this change was prepared.` };
    }
    return content;
  };
  const targetFree = (path: string): ApplyError | undefined =>
    existing.has(pathKey(path)) ? { code: "already_exists", path, message: `"${path}" already exists.` } : undefined;

  for (const op of changeset.operations) {
    switch (op.kind) {
      case "edit": {
        const base = requireBase(op.path, op.baseHash);
        if (typeof base !== "string") return fail(base);
        const after = applyEdits(base, op.edits);
        if (after === undefined) {
          return fail({ code: "edit_out_of_range", path: op.path, message: `An edit in "${op.path}" lies outside the file.` });
        }
        next.set(op.path, after);
        changes.push({ path: op.path, before: base, after });
        break;
      }
      case "create": {
        const taken = targetFree(op.path);
        if (taken) return fail(taken);
        next.set(op.path, op.content);
        changes.push({ path: op.path, after: op.content });
        break;
      }
      case "delete": {
        const base = requireBase(op.path, op.baseHash);
        if (typeof base !== "string") return fail(base);
        next.delete(op.path);
        changes.push({ path: op.path, before: base });
        break;
      }
      case "move": {
        const base = requireBase(op.from, op.baseHash);
        if (typeof base !== "string") return fail(base);
        const taken = targetFree(op.to);
        if (taken) return fail(taken);
        next.delete(op.from);
        next.set(op.to, base);
        changes.push({ path: op.from, before: base }, { path: op.to, after: base });
        break;
      }
    }
  }
  return { ok: true, files: next, changes };
}

function invertEdits(base: string, edits: readonly TextEdit[]): TextEdit[] {
  let delta = 0;
  return edits.map((edit) => {
    const start = edit.start + delta;
    const inverse: TextEdit = { start, end: start + edit.newText.length, newText: base.slice(edit.start, edit.end) };
    delta += edit.newText.length - (edit.end - edit.start);
    return inverse;
  });
}

/**
 * Builds the changeset that undoes `changeset`, given the files it was applied to. Applying the
 * inverse to the result restores `before` exactly (property-tested). The inverse's base hashes
 * describe the *after* state, so undoing a file that has since changed is refused as stale.
 */
export function invertChangeset(
  changeset: Changeset,
  before: FileSet,
  policy: ChangesetPolicy = DEFAULT_CHANGESET_POLICY,
): InvertResult {
  const applied = applyChangeset(changeset, before, policy);
  if (!applied.ok) return applied;

  const inverseOps: FileOperation[] = [];
  for (const op of changeset.operations) {
    switch (op.kind) {
      case "edit": {
        const base = before.get(op.path)!;
        const after = applied.files.get(op.path)!;
        inverseOps.push({ kind: "edit", path: op.path, baseHash: sha256Hex(after), edits: invertEdits(base, op.edits) });
        break;
      }
      case "create":
        inverseOps.push({ kind: "delete", path: op.path, baseHash: sha256Hex(op.content) });
        break;
      case "delete":
        inverseOps.push({ kind: "create", path: op.path, content: before.get(op.path)! });
        break;
      case "move":
        inverseOps.push({ kind: "move", from: op.to, to: op.from, baseHash: op.baseHash });
        break;
    }
  }
  const inverse: Changeset = {
    description: `Undo: ${changeset.description}`,
    ...(changeset.step === undefined ? {} : { step: changeset.step }),
    operations: inverseOps,
  };
  return { ok: true, inverse };
}

/** Convenience for building an `edit` operation from the base content it is computed against. */
export function editFile(path: string, base: string, edits: readonly TextEdit[]): FileOperation {
  return { kind: "edit", path, baseHash: sha256Hex(base), edits };
}
