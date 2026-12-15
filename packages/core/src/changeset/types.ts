/**
 * Changesets (ADR 0011): a modification of user code expressed as immutable data. Nothing in this
 * folder touches a file system; applying a changeset to real files is the extension's job, and only
 * after the user approves a preview.
 *
 * Paths are project-relative with forward slashes. Edit offsets are UTF-16 code-unit offsets into
 * the file content the changeset was computed against (its *base*).
 */

/** Replaces `[start, end)` of the base content with `newText`. Insertion: `start === end`. */
export interface TextEdit {
  readonly start: number;
  readonly end: number;
  readonly newText: string;
}

/** Edits an existing file. `edits` must be sorted and non-overlapping. */
export interface EditFile {
  readonly kind: "edit";
  readonly path: string;
  /** SHA-256 (hex) of the content the edits were computed against. */
  readonly baseHash: string;
  readonly edits: readonly TextEdit[];
}

export interface CreateFile {
  readonly kind: "create";
  readonly path: string;
  readonly content: string;
}

export interface DeleteFile {
  readonly kind: "delete";
  readonly path: string;
  readonly baseHash: string;
}

/** Renames/moves a file without changing its content. */
export interface MoveFile {
  readonly kind: "move";
  readonly from: string;
  readonly to: string;
  readonly baseHash: string;
}

export type FileOperation = EditFile | CreateFile | DeleteFile | MoveFile;

export interface Changeset {
  /** Human-readable, e.g. "Rename `Player.speed` to `moveSpeed`". Shown in the preview. */
  readonly description: string;
  /** The plan step that produced it, if any. */
  readonly step?: string;
  readonly operations: readonly FileOperation[];
}

/** Project files by project-relative path. Used for the real tree and for in-memory overlays. */
export type FileSet = ReadonlyMap<string, string>;

/** What happened to one path when a changeset was applied. */
export interface FileChange {
  readonly path: string;
  /** Content before; absent if the file was created. */
  readonly before?: string;
  /** Content after; absent if the file was deleted. */
  readonly after?: string;
}
