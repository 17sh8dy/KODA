/**
 * Path rules for changesets (ADR 0011, decision 5). Pure string checks: they reject anything that
 * is not a plain project-relative path to an allowed kind of file. They cannot see symlinks or the
 * real root; the code that applies a changeset to disk must additionally resolve and re-check
 * containment (Phase 3 step 7).
 */

export interface ChangesetPolicy {
  /** Lower-case extensions (with the dot) that may be edited, created, moved or deleted. */
  readonly allowedExtensions: readonly string[];
  /** Directory names that may not appear anywhere in a path (compared case-insensitively). */
  readonly forbiddenDirectories: readonly string[];
  /** More files than this need the user to expand the list before approving (not an error). */
  readonly maxFilesWithoutExpansion: number;
}

export const DEFAULT_CHANGESET_POLICY: ChangesetPolicy = {
  allowedExtensions: [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"],
  forbiddenDirectories: [".git", "node_modules", ".vscode"],
  maxFilesWithoutExpansion: 25,
};

export type PathProblem =
  | "empty"
  | "absolute"
  | "drive_or_stream"
  | "backslash"
  | "traversal"
  | "empty_segment"
  | "bad_character"
  | "windows_reserved"
  | "forbidden_directory"
  | "unsupported_type";

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Returns the first problem with a project-relative path, or `undefined` if it is acceptable. */
export function checkPath(path: string, policy: ChangesetPolicy = DEFAULT_CHANGESET_POLICY): PathProblem | undefined {
  if (path.length === 0) return "empty";
  if (path.includes("\\")) return "backslash";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(path)) return "bad_character";
  if (path.startsWith("/")) return "absolute";
  // "C:", "C:foo" and NTFS alternate data streams ("file.ts:stream") all contain a colon.
  if (path.includes(":")) return "drive_or_stream";
  if (/[<>"|?*]/.test(path)) return "bad_character";

  const segments = path.split("/");
  for (const segment of segments) {
    if (segment === "") return "empty_segment";
    if (segment === "." || segment === "..") return "traversal";
    // Windows silently drops trailing dots and spaces, so "a.ts." names the same file as "a.ts".
    if (/[. ]$/.test(segment)) return "bad_character";
    if (RESERVED.test(segment.split(".")[0] ?? "")) return "windows_reserved";
  }

  const forbidden = new Set(policy.forbiddenDirectories.map((d) => d.toLowerCase()));
  for (const directory of segments.slice(0, -1)) {
    if (forbidden.has(directory.toLowerCase())) return "forbidden_directory";
  }
  if (forbidden.has((segments[segments.length - 1] ?? "").toLowerCase())) return "forbidden_directory";

  const name = segments[segments.length - 1] ?? "";
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot).toLowerCase() : "";
  if (!policy.allowedExtensions.includes(extension)) return "unsupported_type";
  return undefined;
}

/** Key used to detect two paths that name the same file on a case-insensitive file system. */
export function pathKey(path: string): string {
  return path.toLowerCase();
}
