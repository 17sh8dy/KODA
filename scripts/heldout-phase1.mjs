#!/usr/bin/env node
// Runs the held-out evaluation on the FROZEN Phase 1 code (git tag `phase-1-frozen`), not on the
// current working tree. Uses a git worktree at .worktrees/phase-1-frozen (gitignored) and writes
// records to this repository's bench/results. Requires KODA_HELDOUT_DIR (or --heldout-dir).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TAG = "phase-1-frozen";
// Calibration is deliberately excluded: thresholds must never be (or appear to be) chosen on held-out data.
const SUITES = [
  "nlu-a", "nlu-b", "nlu-c", "nlu-d", "nlu-e", "nlu-shipped", "baseline-naive-bayes",
  "ablation-e-no-confusion", "ablation-e-no-frames", "ablation-e-no-lemmatize", "ablation-e-no-multiword",
  "ablation-e-no-phonetic", "ablation-e-no-project-words",
  "robustness-e-noise05", "robustness-e-noise10", "robustness-e-noise20", "robustness-e-noise10-identifiers",
  "spelling-b", "spelling-c",
];

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const worktree = join(repo, ".worktrees", TAG);
const shell = process.platform === "win32";
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: "inherit", shell });
const read = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8" }).trim();

const heldoutArgs = process.argv.slice(2);
if (!process.env.KODA_HELDOUT_DIR && !heldoutArgs.includes("--heldout-dir")) {
  console.error("Set KODA_HELDOUT_DIR (or pass --heldout-dir <path>) to your held-out folder.");
  process.exit(2);
}

// `rev-list -n 1` resolves tag -> commit without the `^{commit}` syntax, whose braces some
// Windows git builds (msys2) strip from argv.
const tagCommit = read("git", ["rev-list", "-n", "1", TAG], repo);
if (!existsSync(worktree)) run("git", ["worktree", "add", "--detach", worktree, TAG], repo);
const head = read("git", ["rev-parse", "HEAD"], worktree);
if (head !== tagCommit) {
  console.error(`${worktree} is at ${head}, expected ${TAG} (${tagCommit}). Remove it with: git worktree remove ${worktree}`);
  process.exit(1);
}
if (!existsSync(join(worktree, "node_modules"))) run("npm", ["ci", "--no-audit", "--no-fund"], worktree);
run("npm", ["run", "build"], worktree);

console.log(`\nEvaluating held-out data with ${TAG} (${tagCommit.slice(0, 12)})\n`);
run(
  "node",
  ["bench/runner/dist/cli.js", ...SUITES, "--heldout", "--results-dir", join(repo, "bench", "results"), ...heldoutArgs],
  worktree,
);
