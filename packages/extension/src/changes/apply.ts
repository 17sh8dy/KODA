/**
 * The only code in KODA that writes to the user's files (ADR 0011). Reached only from an explicit
 * approval or undo.
 */
import { lstat, readFile, realpath } from "node:fs/promises";
import { dirname, isAbsolute, relative } from "node:path";
import { applyChangeset, checkPath, editFile, sha256Hex, type Changeset, type FileChange, type FileOperation } from "@koda/core";
import * as vscode from "vscode";

export interface Prepared {
  readonly changes: readonly FileChange[];
  readonly documents: ReadonlyMap<string, vscode.TextDocument>;
}

export type Outcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i;

function isInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

/** Unsaved source files inside the folder: KODA reads from disk, so it must not ignore them. */
export function unsavedSources(folder: vscode.Uri): string[] {
  return vscode.workspace.textDocuments
    .filter((d) => d.isDirty && d.uri.scheme === "file" && SOURCE.test(d.uri.fsPath) && isInside(folder.fsPath, d.uri.fsPath))
    .map((d) => vscode.workspace.asRelativePath(d.uri, false));
}

/** The real location of the closest folder that exists above `path`. */
async function existingParent(path: string): Promise<string> {
  for (let folder = dirname(path); ; folder = dirname(folder)) {
    try {
      return await realpath(folder);
    } catch (error) {
      if (dirname(folder) === folder) throw error;
    }
  }
}

const exists = (path: string) => lstat(path).then(
  () => true,
  () => false,
);

/** Reads the current files and applies the changeset in memory. Writes nothing. */
export async function prepare(folder: vscode.Uri, changeset: Changeset, undoing = false): Promise<Outcome<Prepared>> {
  const files = new Map<string, string>();
  const documents = new Map<string, vscode.TextDocument>();
  const root = await realpath(folder.fsPath);
  for (const op of changeset.operations) {
    // Files are only ever deleted to undo their creation.
    if (op.kind === "move" || (op.kind === "delete" && !undoing)) return { ok: false, message: `KODA cannot ${op.kind} files.` };
    const problem = checkPath(op.path);
    if (problem) return { ok: false, message: `"${op.path}" is not an allowed path (${problem}).` };
    const uri = vscode.Uri.joinPath(folder, op.path);
    if (op.kind === "create") {
      const parent = await existingParent(uri.fsPath);
      if (parent !== root && !isInside(root, parent)) return { ok: false, message: `"${op.path}" is outside this folder.` };
      if (await exists(uri.fsPath)) return { ok: false, message: `"${op.path}" already exists.` };
      continue;
    }
    try {
      if (!isInside(root, await realpath(uri.fsPath))) return { ok: false, message: `"${op.path}" points outside the workspace.` };
      const document = await vscode.workspace.openTextDocument(uri);
      documents.set(op.path, document);
      files.set(op.path, document.getText());
      // The editor's copy can lag behind the disk; never delete something newer than it.
      if (op.kind === "delete" && (await readFile(uri.fsPath, "utf8")).replace(/^\uFEFF/, "") !== document.getText()) {
        return { ok: false, message: `"${op.path}" changed on disk since it was created.` };
      }
    } catch {
      return { ok: false, message: `"${op.path}" can no longer be read.` };
    }
  }
  const applied = applyChangeset(changeset, files);
  if (!applied.ok) return { ok: false, message: applied.error.message };
  return { ok: true, value: { changes: applied.changes, documents } };
}

/**
 * Applies a changeset as one WorkspaceEdit (all or nothing, and undoable with the editor's undo),
 * saves the files, and returns the changeset that reverses it.
 */
export async function write(folder: vscode.Uri, changeset: Changeset, undoing = false): Promise<Outcome<{ inverse: Changeset; unsaved: string[] }>> {
  const unsavedBefore = unsavedSources(folder);
  if (unsavedBefore.length > 0) return { ok: false, message: `Save your files first: ${unsavedBefore.join(", ")}` };
  const prepared = await prepare(folder, changeset, undoing);
  if (!prepared.ok) return prepared;
  const { documents, changes } = prepared.value;

  const edit = new vscode.WorkspaceEdit();
  for (const op of changeset.operations) {
    if (op.kind === "create") {
      edit.createFile(vscode.Uri.joinPath(folder, op.path), { overwrite: false, contents: new TextEncoder().encode(op.content) });
      continue;
    }
    if (op.kind === "delete") {
      edit.deleteFile(documents.get(op.path)!.uri, { recursive: false });
      continue;
    }
    if (op.kind !== "edit") continue;
    const document = documents.get(op.path)!;
    for (const e of op.edits) {
      edit.replace(document.uri, new vscode.Range(document.positionAt(e.start), document.positionAt(e.end)), e.newText);
    }
  }
  if (!(await vscode.workspace.applyEdit(edit))) return { ok: false, message: "The editor refused the change. Nothing was modified." };

  const unsaved: string[] = [];
  for (const op of changeset.operations) {
    if (op.kind === "edit" && !(await documents.get(op.path)!.save())) unsaved.push(op.path);
  }

  // Reverse from what is actually there now (format-on-save may have touched it).
  const operations: FileOperation[] = [];
  for (const change of changes) {
    if (change.after === undefined) {
      operations.push({ kind: "create", path: change.path, content: change.before! });
      continue;
    }
    if (change.before === undefined) {
      const created = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(folder, change.path));
      operations.push({ kind: "delete", path: change.path, baseHash: sha256Hex(created.getText()) });
      continue;
    }
    const now = documents.get(change.path)!.getText();
    operations.push(editFile(change.path, now, [{ start: 0, end: now.length, newText: change.before }]));
  }
  return { ok: true, value: { inverse: { description: `Undo: ${changeset.description}`, operations }, unsaved } };
}
