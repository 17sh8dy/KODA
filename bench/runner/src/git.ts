import { execFileSync } from "node:child_process";

export interface GitState {
  /** Full commit hash, or null when not inside a git repository. */
  readonly commit: string | null;
  /** True when tracked or untracked files (outside excluded paths) differ from the commit. */
  readonly dirty: boolean;
}

/**
 * Benchmark output does not affect what is being measured, so writing a record must not make
 * the next run look dirty.
 */
export const DEFAULT_DIRTY_EXCLUDES: readonly string[] = ["bench/results"];

export function gitState(repoRoot: string, excludes: readonly string[] = DEFAULT_DIRTY_EXCLUDES): GitState {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    const commit = git("rev-parse", "HEAD");
    const status = git(
      "status",
      "--porcelain",
      "--untracked-files=normal",
      "--",
      ".",
      ...excludes.map((path) => `:(exclude)${path}`),
    );
    return { commit, dirty: status.length > 0 };
  } catch {
    return { commit: null, dirty: true };
  }
}
