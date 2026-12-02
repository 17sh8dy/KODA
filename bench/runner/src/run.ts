import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, release } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { performance } from "node:perf_hooks";
import { CORE_VERSION } from "@koda/core";
import { loadDataset, type Dataset } from "./dataset.js";
import { gitState } from "./git.js";
import { canonicalJson, sha256 } from "./hash.js";
import { appendLedger, resolveHeldoutDir } from "./heldout.js";
import { SUITES, type Metrics } from "./suites.js";
import { loadVocabularies } from "./vocabulary.js";

export const RUNNER_VERSION = "0.2.0";
export const RECORD_SCHEMA_VERSION = 2;

export interface SuiteConfig {
  /** Which suite implementation runs (bench/runner/src/suites.ts). */
  readonly kind: string;
  /** Training split directory, relative to the repository root. */
  readonly train: string;
  /** Development evaluation split directory, relative to the repository root. */
  readonly evaluation: string;
  readonly [key: string]: unknown;
}

export interface DatasetIdentity {
  readonly split: "train" | "evaluation" | "heldout" | "vocabulary";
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
  readonly timings: Readonly<Record<string, number>>;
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
  /** Suite id: a directory name under bench/suites. */
  readonly suite: string;
  readonly repoRoot: string;
  readonly seed?: number;
  readonly heldout?: { readonly dirFlag?: string | undefined; readonly dirEnv?: string | undefined };
  /** Where records and the held-out ledger are written. Defaults to `<repo>/bench/results`. */
  readonly resultsDir?: string;
  /** Write per-example rows next to the record (development data only). */
  readonly details?: boolean;
}

/** Suite ids found under bench/suites, sorted. */
export function listSuites(repoRoot: string): string[] {
  const dir = join(repoRoot, "bench", "suites");
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "config.json")))
    .map((d) => d.name)
    .sort();
}

export function runBenchmark(options: RunOptions): { record: RunRecord; recordPath: string; detailsPath?: string } {
  const start = performance.now();
  const isHeldout = options.heldout !== undefined;
  if (isHeldout && options.details) throw new Error("--details is not available for held-out runs (aggregate output only).");

  const repoRoot = resolve(options.repoRoot);
  const suiteDir = join(repoRoot, "bench", "suites", options.suite);
  if (!existsSync(join(suiteDir, "config.json"))) {
    throw new Error(`Unknown suite "${options.suite}". Available: ${listSuites(repoRoot).join(", ")}`);
  }
  const config = JSON.parse(readFileSync(join(suiteDir, "config.json"), "utf8")) as SuiteConfig;
  const suite = SUITES.get(config.kind);
  if (!suite) throw new Error(`Suite "${options.suite}" has unknown kind "${config.kind}"`);

  const train = loadDataset(join(repoRoot, config.train));
  const evaluation = isHeldout
    ? loadDataset(resolveHeldoutDir({ requested: true, dirFlag: options.heldout?.dirFlag, dirEnv: options.heldout?.dirEnv, repoRoot }))
    : loadDataset(join(repoRoot, config.evaluation));
  const vocabularies = loadVocabularies(join(repoRoot, "bench", "fixtures", "vocabularies"));
  const loaded = performance.now();

  const resultsDir = options.resultsDir ?? join(repoRoot, "bench", "results");
  const timestamp = new Date().toISOString();
  const git = gitState(repoRoot);
  const stamp = timestamp.replace(/[:.]/g, "-");
  const name = `${stamp}-${git.commit?.slice(0, 7) ?? "nogit"}${isHeldout ? "-heldout" : ""}`;
  mkdirSync(join(resultsDir, options.suite), { recursive: true });
  const detailsPath = options.details ? join(resultsDir, options.suite, `${name}.details.jsonl`) : undefined;
  if (detailsPath) writeFileSync(detailsPath, "");

  const seed = options.seed ?? 0;
  const result = suite.run({
    repoRoot,
    config,
    train,
    evaluation,
    vocabularies: vocabularies.byId,
    seed,
    ...(detailsPath ? { details: (row: unknown) => appendFileSync(detailsPath, JSON.stringify(row) + "\n") } : {}),
  });
  const finished = performance.now();

  const rel = (path: string) => relative(repoRoot, path).split(sep).join("/");
  const describe = (split: DatasetIdentity["split"], dataset: Dataset): DatasetIdentity[] =>
    dataset.files.map((f) => ({ split, file: split === "heldout" ? f.name : rel(f.path), sha256: f.sha256 }));

  const record: RunRecord = {
    schemaVersion: RECORD_SCHEMA_VERSION,
    identity: {
      suite: options.suite,
      runnerVersion: RUNNER_VERSION,
      coreVersion: CORE_VERSION,
      commit: git.commit,
      dirty: git.dirty,
      reproducible: git.commit !== null && !git.dirty,
      heldout: isHeldout,
      config,
      configSha256: sha256(canonicalJson(config)),
      datasets: [
        ...describe("train", train),
        ...describe(isHeldout ? "heldout" : "evaluation", evaluation),
        ...vocabularies.files.map((f) => ({ split: "vocabulary" as const, file: rel(f.path), sha256: f.sha256 })),
      ],
      seed,
    },
    metrics: result.metrics,
    timings: {
      loadMs: round(loaded - start),
      suiteMs: round(finished - loaded),
      totalMs: round(performance.now() - start),
      ...(result.timings ?? {}),
    },
    environment: {
      timestamp,
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      osRelease: release(),
      cpuModel: cpus()[0]?.model.trim() ?? "unknown",
      cpuCount: cpus().length,
    },
  };

  const recordPath = join(resultsDir, options.suite, `${name}.json`);
  writeFileSync(recordPath, JSON.stringify(record, null, 2) + "\n", "utf8");

  if (isHeldout) {
    appendLedger(join(resultsDir, "heldout-ledger.jsonl"), {
      timestamp,
      suite: options.suite,
      commit: git.commit,
      dirty: git.dirty,
      configSha256: record.identity.configSha256,
      datasets: record.identity.datasets.filter((d) => d.split === "heldout"),
      metrics: result.metrics,
    });
  }
  return { record, recordPath, ...(detailsPath ? { detailsPath } : {}) };
}

/** Human-readable summary. Contains only identity and aggregate metrics. */
export function formatSummary(record: RunRecord, recordPath: string): string {
  const { identity } = record;
  const lines = [
    `suite        ${identity.suite}${identity.heldout ? " (HELD-OUT, aggregate only)" : ""}`,
    `commit       ${identity.commit?.slice(0, 12) ?? "none"}${identity.dirty ? " (dirty)" : ""}`,
    `reproducible ${identity.reproducible}`,
    `config       ${identity.configSha256.slice(0, 12)}  seed ${identity.seed}`,
    ...Object.entries(record.metrics).map(([k, v]) => `  ${k.padEnd(28)} ${v}`),
    `total        ${record.timings.totalMs} ms`,
    `record       ${recordPath}`,
  ];
  return lines.join("\n");
}

function round(ms: number): number {
  return Math.round(ms * 1000) / 1000;
}
