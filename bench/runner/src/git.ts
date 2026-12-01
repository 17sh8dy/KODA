import { execFileSync } from "node:child_process";

export interface GitState {
  /** Full commit hash, or null when not inside a git repository. */
  readonly commit: string | null;
  /** True when tracked or untracked files differ from the commit. */
  readonly dirty: boolean;
}

export function gitState(repoRoot: string): GitState {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    const commit = git("rev-parse", "HEAD");
    const status = git("status", "--porcelain", "--untracked-files=normal");
    return { commit, dirty: status.length > 0 };
  } catch {
    return { commit: null, dirty: true };
  }
}
