import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitState } from "../src/git.js";
import { tempDir } from "./helpers.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.invalid", ...args], { cwd, stdio: "ignore" });

describe("gitState", () => {
  it("reports clean, then dirty after a change, then dirty for untracked files", () => {
    const repo = tempDir({ "a.txt": "1" });
    git(repo, "init", "-q");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "init");

    const clean = gitState(repo);
    expect(clean.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(clean.dirty).toBe(false);

    writeFileSync(join(repo, "a.txt"), "2");
    expect(gitState(repo)).toEqual({ commit: clean.commit, dirty: true });

    git(repo, "checkout", "--", "a.txt");
    writeFileSync(join(repo, "new.txt"), "x");
    expect(gitState(repo).dirty).toBe(true);
  });

  it("ignores benchmark output under bench/results", () => {
    const repo = tempDir({ "a.txt": "1" });
    git(repo, "init", "-q");
    git(repo, "add", ".");
    git(repo, "commit", "-q", "-m", "init");
    const results = join(repo, "bench", "results", "smoke");
    mkdirSync(results, { recursive: true });
    writeFileSync(join(results, "record.json"), "{}");
    expect(gitState(repo).dirty).toBe(false);
    expect(gitState(repo, []).dirty).toBe(true);
  });

  it("reports no commit outside a repository", () => {
    expect(gitState(tempDir())).toEqual({ commit: null, dirty: true });
  });
});
