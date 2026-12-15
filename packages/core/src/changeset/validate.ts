import { checkPath, pathKey, DEFAULT_CHANGESET_POLICY, type ChangesetPolicy, type PathProblem } from "./paths.js";
import type { Changeset, FileOperation } from "./types.js";

export type ChangesetErrorCode =
  | "empty_changeset"
  | "bad_path"
  | "duplicate_path"
  | "bad_hash"
  | "empty_edit_list"
  | "bad_edit"
  | "move_to_self";

export interface ChangesetError {
  readonly code: ChangesetErrorCode;
  readonly path?: string;
  readonly problem?: PathProblem;
  readonly message: string;
}

export interface ChangesetSummary {
  /** Distinct files affected (a move counts once). */
  readonly files: number;
  readonly edited: number;
  readonly textEdits: number;
  readonly created: number;
  readonly deleted: number;
  readonly moved: number;
  /** Every path involved, sorted. */
  readonly paths: readonly string[];
  /** True when the user must expand the file list before approving (ADR 0011). */
  readonly requiresExpansion: boolean;
}

export type ChangesetValidation =
  | { readonly ok: true; readonly summary: ChangesetSummary }
  | { readonly ok: false; readonly errors: readonly ChangesetError[] };

const HASH = /^[0-9a-f]{64}$/;

function pathsOf(op: FileOperation): string[] {
  return op.kind === "move" ? [op.from, op.to] : [op.path];
}

/**
 * Checks everything that can be checked without file contents: paths, duplicate/aliasing paths,
 * hash shapes and edit shapes. Content-dependent checks (stale base, out-of-range edits) happen when
 * the changeset is applied.
 */
export function validateChangeset(changeset: Changeset, policy: ChangesetPolicy = DEFAULT_CHANGESET_POLICY): ChangesetValidation {
  const errors: ChangesetError[] = [];
  if (changeset.operations.length === 0) {
    return { ok: false, errors: [{ code: "empty_changeset", message: "The change contains no file operations." }] };
  }

  const seen = new Map<string, string>();
  let edited = 0;
  let textEdits = 0;
  let created = 0;
  let deleted = 0;
  let moved = 0;
  const allPaths: string[] = [];

  for (const op of changeset.operations) {
    for (const path of pathsOf(op)) {
      const problem = checkPath(path, policy);
      if (problem) {
        errors.push({ code: "bad_path", path, problem, message: `"${path}" is not an allowed path (${problem}).` });
        continue;
      }
      const key = pathKey(path);
      const previous = seen.get(key);
      if (previous !== undefined) {
        errors.push({
          code: "duplicate_path",
          path,
          message: previous === path ? `"${path}" is touched more than once.` : `"${path}" and "${previous}" are the same file on a case-insensitive file system.`,
        });
      } else {
        seen.set(key, path);
        allPaths.push(path);
      }
    }

    if (op.kind === "move" && pathKey(op.from) === pathKey(op.to)) {
      errors.push({ code: "move_to_self", path: op.from, message: `"${op.from}" is moved onto itself.` });
    }
    if ((op.kind === "edit" || op.kind === "delete" || op.kind === "move") && !HASH.test(op.baseHash)) {
      errors.push({ code: "bad_hash", path: op.kind === "move" ? op.from : op.path, message: "The base hash is not a SHA-256 hex digest." });
    }

    if (op.kind === "edit") {
      edited++;
      textEdits += op.edits.length;
      if (op.edits.length === 0) errors.push({ code: "empty_edit_list", path: op.path, message: `"${op.path}" has no edits.` });
      let previousEnd = 0;
      for (const edit of op.edits) {
        const ok =
          Number.isInteger(edit.start) &&
          Number.isInteger(edit.end) &&
          edit.start >= 0 &&
          edit.end >= edit.start &&
          edit.start >= previousEnd;
        if (!ok) {
          errors.push({ code: "bad_edit", path: op.path, message: `"${op.path}" has an invalid, unsorted or overlapping edit.` });
          break;
        }
        previousEnd = edit.end;
      }
    } else if (op.kind === "create") created++;
    else if (op.kind === "delete") deleted++;
    else moved++;
  }

  if (errors.length > 0) return { ok: false, errors };
  const files = changeset.operations.length;
  return {
    ok: true,
    summary: {
      files,
      edited,
      textEdits,
      created,
      deleted,
      moved,
      paths: [...allPaths].sort(),
      requiresExpansion: files > policy.maxFilesWithoutExpansion,
    },
  };
}
