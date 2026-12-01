import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, release } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { performance } from "node:perf_hooks";
import { CORE_VERSION } from "@koda/core";
import { loadDataset, type Dataset } from "./dataset.js";
import { gitState } from "./git.js";
import { canonicalJson, sha256 } from "./hash.js";
import { appendLedger, resolveHeldoutDir } from "./heldout.js";
import { SUITES, type Metrics } from "./suites.js";

export const RUNNER_VERSION = "0.0.1";
export const RECORD_SCHEMA_VERSION = 1;

export interface SuiteConfig {
  /** Training split directory, relative to the repository root. */
  readonly train: string;
  /** Development evaluation split directory, relative to the repository root. */
  readonly evaluation: string;
}

export interface DatasetIdentity {
  readonly split: "train" | "evaluation" | "heldout";
  /** Repo-relative POSIX path for development data; file name only for held-out data. */
  readonly file: string;
  readonly sha256: string;
}

/** See ADR 0007. Only `identity` and `metrics` are expected to be identical across reruns. */
export interface RunRecord {
  readonly schemaVersion: number;
  readonly identity: {
    readonly suite: string;
    readonly runnerVersion: string;
    readonly coreVersion: string;
    readonly commit: string | null;
    readonly dirty: boolean;
    readonly reproducible: boolean;
    readonly heldout: boolean;
    readonly config: SuiteConfig;
    readonly configSha256: string;
    readonly datasets: readonly DatasetIdentity[];
    readonly seed: number;
  };
  readonly metrics: Metrics;
  readonly timings: { readonly loadMs: number; readonly suiteMs: number; readonly totalMs: number };
  readonly environment: {
    readonly timestamp: string;
    readonly node: string;
    readonly platform: string;
    readonly arch: string;
    readonly osRelease: string;
    readonly cpuModel: string;
    readonly cpuCount: number;
  };
}

export interface RunOptions {
  readonly suite: string;
  readonly repoRoot: string;
  readonly seed?: number;
  readonly heldout?: { readonly dirFlag?: string | undefined; readonly dirEnv?: string | undefined };
  /** Where records and the held-out ledger are written. Defaults to `<repo>/bench/results`. */
  readonly resultsDir?: string;
}

export function runBenchmark(options: RunOptions): { record: RunRecord; recordPath: string } {
  const start = performance.now();
  const suite = SUITES.get(options.suite);
  if (!suite) throw new Error(`Unknown suite "${options.suite}". Available: ${[...SUITES.keys()].join(", ")}`);

  const repoRoot = resolve(options.repoRoot);
  const configText = readFileSync(join(repoRoot, "bench", "suites", suite.id, "config.json"), "utf8");
  const config = JSON.parse(configText) as SuiteConfig;
  const isHeldout = options.heldout !== undefined;

  const train = loadDataset(join(repoRoot, config.train));
  const evaluation = isHeldout
    ? loadDataset(
        resolveHeldoutDir({
          requested: true,
          dirFlag: options.heldout?.dirFlag,
          dirEnv: options.heldout?.dirEnv,
          repoRoot,
        }),
      )
    : loadDataset(join(repoRoot, config.evaluation));
  const loaded = performance.now();

  const seed = options.seed ?? 0;
  const metrics = suite.run({ train, evaluation, seed });
  const finished = performance.now();

  const git = gitState(repoRoot);
  const describe = (split: DatasetIdentity["split"], dataset: Dataset): DatasetIdentity[] =>
    dataset.files.map((f) => ({
      split,
      file: split === "heldout" ? f.name : relative(repoRoot, f.path).split(sep).join("/"),
      sha256: f.sha256,
    }));

  const record: RunRecord = {
    schemaVersion: RECORD_SCHEMA_VERSION,
    identity: {
      suite: suite.id,
      runnerVersion: RUNNER_VERSION,
      coreVersion: CORE_VERSION,
      commit: git.commit,
      dirty: git.dirty,
      reproducible: git.commit !== null && !git.dirty,
      heldout: isHeldout,
      config,
      configSha256: sha256(canonicalJson(config)),
      datasets: [...describe("train", train), ...describe(isHeldout ? "heldout" : "evaluation", evaluation)],
      seed,
    },
    metrics,
    timings: {
      loadMs: round(loaded - start),
      suiteMs: round(finished - loaded),
      totalMs: round(performance.now() - start),
    },
    environment: {
      timestamp: new Date().toISOString(),
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      osRelease: release(),
      cpuModel: cpus()[0]?.model.trim() ?? "unknown",
      cpuCount: cpus().length,
    },
  };

  const resultsDir = options.resultsDir ?? join(repoRoot, "bench", "results");
  const stamp = record.environment.timestamp.replace(/[:.]/g, "-");
  const name = `${stamp}-${git.commit?.slice(0, 7) ?? "nogit"}${isHeldout ? "-heldout" : ""}.json`;
  const recordPath = join(resultsDir, suite.id, name);
  mkdirSync(join(resultsDir, suite.id), { recursive: true });
  writeFileSync(recordPath, JSON.stringify(record, null, 2) + "\n", "utf8");

  if (isHeldout) {
    appendLedger(join(resultsDir, "heldout-ledger.jsonl"), {
      timestamp: record.environment.timestamp,
      suite: suite.id,
      commit: git.commit,
      dirty: git.dirty,
      configSha256: record.identity.configSha256,
      datasets: record.identity.datasets,
      metrics,
    });
  }
  return { record, recordPath };
}

/** Human-readable summary. Contains only identity and aggregate metrics. */
export function formatSummary(record: RunRecord, recordPath: string): string {
  const { identity } = record;
  const lines = [
    `suite        ${identity.suite}${identity.heldout ? " (HELD-OUT, aggregate only)" : ""}`,
    `commit       ${identity.commit?.slice(0, 12) ?? "none"}${identity.dirty ? " (dirty)" : ""}`,
    `reproducible ${identity.reproducible}`,
    `config       ${identity.configSha256.slice(0, 12)}  seed ${identity.seed}`,
    ...Object.entries(record.metrics).map(([k, v]) => `  ${k.padEnd(14)} ${v}`),
    `total        ${record.timings.totalMs} ms`,
    `record       ${recordPath}`,
  ];
  return lines.join("\n");
}

function round(ms: number): number {
  return Math.round(ms * 1000) / 1000;
}
