// Measures extension performance (ADR 0006): N fresh VS Code launches + bundle size.
// Usage: npm run perf:extension [-- --runs N] [-- --no-record]
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { cpus, release, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { extensionRoot, launchTests } from "./launch.mjs";

/** Initial goals, reported but not enforced (ADR 0006). */
const GOALS = { activateMs: 50, bundleBytes: 150 * 1024 };

const { values } = parseArgs({
  options: { runs: { type: "string", default: "5" }, "no-record": { type: "boolean", default: false } },
});
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1) throw new Error("--runs must be a positive integer");

const repoRoot = resolve(extensionRoot, "..", "..");
const scratch = mkdtempSync(join(tmpdir(), "koda-perf-"));
const samples = [];
try {
  for (let i = 0; i < runs; i++) {
    const out = join(scratch, `run-${i}.json`);
    await launchTests({ KODA_PERF_OUT: out });
    samples.push(JSON.parse(readFileSync(out, "utf8")));
    console.log(`run ${i + 1}/${runs}: activate ${samples.at(-1).perf.activateMs} ms`);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

const stat = (key) => {
  const xs = samples.map((s) => s.perf[key]).filter((v) => typeof v === "number").sort((a, b) => a - b);
  const mid = Math.floor(xs.length / 2);
  const median = xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
  return { median: Math.round(median * 1000) / 1000, max: xs.at(-1), samples: xs.length };
};

const bundle = readFileSync(join(extensionRoot, "dist", "extension.cjs"));
const workerBytes = statSync(join(extensionRoot, "dist", "worker.cjs")).size;
const mediaDir = join(extensionRoot, "media");
const mediaBytes = readdirSync(mediaDir).reduce((sum, f) => sum + statSync(join(mediaDir, f)).size, 0);
const git = (...args) => {
  try {
    return execFileSync("git", args, { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
};
const commit = git("rev-parse", "HEAD");
// Same rule as the bench runner: benchmark output under bench/results does not make the tree dirty.
const dirty = commit === null || git("status", "--porcelain", "--", ".", ":(exclude)bench/results") !== "";

const timings = {
  moduleEvalMs: stat("moduleEvalMs"),
  hostGapMs: stat("hostGapMs"),
  activateMs: stat("activateMs"),
  sidebarReadyMs: stat("sidebarReadyMs"),
  backgroundInitMs: stat("backgroundInitMs"),
};
const record = {
  schemaVersion: 1,
  identity: { suite: "extension-perf", commit, dirty, reproducible: !dirty, runs },
  // Deterministic for a given commit and toolchain.
  metrics: { bundleBytes: bundle.length, bundleGzipBytes: gzipSync(bundle).length, workerBundleBytes: workerBytes, mediaBytes },
  timings,
  goals: {
    activateMsMedian: { goal: GOALS.activateMs, actual: timings.activateMs.median, met: timings.activateMs.median < GOALS.activateMs },
    bundleBytes: { goal: GOALS.bundleBytes, actual: bundle.length, met: bundle.length < GOALS.bundleBytes },
  },
  environment: {
    timestamp: new Date().toISOString(),
    devNode: process.version,
    extensionHost: samples[0]?.runtime ?? null,
    platform: process.platform,
    arch: process.arch,
    osRelease: release(),
    cpuModel: cpus()[0]?.model.trim() ?? "unknown",
    cpuCount: cpus().length,
  },
};

console.log(JSON.stringify(record, null, 2));
if (!values["no-record"]) {
  const dir = join(repoRoot, "bench", "results", "extension-perf");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${record.environment.timestamp.replace(/[:.]/g, "-")}-${commit?.slice(0, 7) ?? "nogit"}.json`);
  writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
  console.log(`record: ${file}`);
}
