import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatSummary, runBenchmark, type RunRecord } from "../src/index.js";
import { REPO_ROOT, jsonl, tempDir } from "./helpers.js";

describe("runBenchmark", () => {
  it("writes a complete record with identity, metrics, timings and environment", () => {
    const resultsDir = tempDir();
    const { record, recordPath } = runBenchmark({ suite: "smoke", repoRoot: REPO_ROOT, resultsDir });

    const written = JSON.parse(readFileSync(recordPath, "utf8")) as RunRecord;
    expect(written).toEqual(record);
    expect(Object.keys(record).sort()).toEqual(["environment", "identity", "metrics", "schemaVersion", "timings"]);
    expect(record.identity).toMatchObject({
      suite: "smoke",
      heldout: false,
      seed: 0,
      config: { kind: "smoke", train: "bench/datasets/instructions/train", evaluation: "bench/datasets/instructions/dev" },
    });
    expect(record.identity.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(record.identity.reproducible).toBe(!record.identity.dirty);
    expect(record.identity.configSha256).toMatch(/^[0-9a-f]{64}$/);
    const files = record.identity.datasets.map((d) => [d.split, d.file]);
    expect(files).toContainEqual(["train", "bench/datasets/instructions/train/seed.jsonl"]);
    expect(files).toContainEqual(["evaluation", "bench/datasets/instructions/dev/seed.jsonl"]);
    const prefixes: Record<string, RegExp> = {
      train: /^bench\/datasets\/instructions\/train\//,
      evaluation: /^bench\/datasets\/instructions\/dev\//,
      vocabulary: /^bench\/fixtures\/vocabularies\//,
    };
    for (const [split, file] of files) expect(file).toMatch(prefixes[split!]!);
    expect(files.filter(([split]) => split === "vocabulary")).toHaveLength(3);
    expect(record.metrics).toMatchObject({ trainExamples: expect.any(Number), accuracy: expect.any(Number) });
    expect(record.timings.totalMs).toBeGreaterThanOrEqual(0);
    expect(record.environment.node).toBe(process.version);
  });

  it("produces identical identity and metrics for identical inputs (timings/environment may differ)", () => {
    const a = runBenchmark({ suite: "smoke", repoRoot: REPO_ROOT, resultsDir: tempDir(), seed: 7 }).record;
    const b = runBenchmark({ suite: "smoke", repoRoot: REPO_ROOT, resultsDir: tempDir(), seed: 7 }).record;
    expect(b.identity).toEqual(a.identity);
    expect(b.metrics).toEqual(a.metrics);
  });

  it("records the seed in identity", () => {
    const r = runBenchmark({ suite: "smoke", repoRoot: REPO_ROOT, resultsDir: tempDir(), seed: 42 }).record;
    expect(r.identity.seed).toBe(42);
  });

  it("runs the NLU suite deterministically and writes dev details only on request", () => {
    const resultsDir = tempDir();
    const a = runBenchmark({ suite: "nlu-a", repoRoot: REPO_ROOT, resultsDir, details: true });
    const b = runBenchmark({ suite: "nlu-a", repoRoot: REPO_ROOT, resultsDir: tempDir() });
    expect(b.record.metrics).toEqual(a.record.metrics);
    expect(a.record.metrics).toMatchObject({ pipeline: "A", examples: expect.any(Number), writeExecuted: 0 });
    expect(a.record.timings).toHaveProperty("perInstructionP95Ms");
    const rows = readFileSync(a.detailsPath!, "utf8").trim().split("\n");
    expect(rows).toHaveLength(a.record.metrics.examples as number);
    expect(b.detailsPath).toBeUndefined();
  });

  it("refuses per-example details for held-out runs", () => {
    expect(() =>
      runBenchmark({ suite: "nlu-a", repoRoot: REPO_ROOT, resultsDir: tempDir(), details: true, heldout: { dirFlag: tempDir() } }),
    ).toThrow(/not available for held-out/);
  });

  it("rejects unknown suites", () => {
    expect(() => runBenchmark({ suite: "nope", repoRoot: REPO_ROOT, resultsDir: tempDir() })).toThrow(/Unknown suite/);
  });

  describe("held-out mode", () => {
    const marker = "HELDOUT-MARKER-7f3a";
    const heldoutFiles = () => ({
      "set.jsonl": jsonl(
        { id: "HELDOUT-ID-ONE", text: `${marker} make a function`, intent: "create_function" },
        { id: "HELDOUT-ID-TWO", text: `${marker} explain this`, intent: "explain_code" },
      ),
    });

    it("refuses without a configured location", () => {
      expect(() =>
        runBenchmark({ suite: "smoke", repoRoot: REPO_ROOT, resultsDir: tempDir(), heldout: {} }),
      ).toThrow(/No held-out location/);
    });

    it("records aggregates and hashes only, and appends to the ledger", () => {
      const heldoutDir = tempDir(heldoutFiles());
      const resultsDir = tempDir();
      const first = runBenchmark({ suite: "smoke", repoRoot: REPO_ROOT, resultsDir, heldout: { dirEnv: heldoutDir } });
      runBenchmark({ suite: "smoke", repoRoot: REPO_ROOT, resultsDir, heldout: { dirFlag: heldoutDir } });

      const recordText = readFileSync(first.recordPath, "utf8");
      const summary = formatSummary(first.record, first.recordPath);
      const ledger = readFileSync(join(resultsDir, "heldout-ledger.jsonl"), "utf8");
      for (const text of [recordText, summary, ledger]) {
        expect(text).not.toContain(marker);
        // (Example ids are distinctive: random temp-folder names in the summary can't collide with them.)
        expect(text).not.toContain("HELDOUT-ID-ONE");
        expect(text.toLowerCase()).not.toContain(heldoutDir.toLowerCase().replaceAll("\\", "\\\\"));
        expect(text.toLowerCase()).not.toContain(heldoutDir.toLowerCase());
      }
      expect(first.record.identity.heldout).toBe(true);
      expect(first.record.identity.datasets.filter((d) => d.split === "heldout")).toEqual([
        { split: "heldout", file: "set.jsonl", sha256: expect.stringMatching(/^[0-9a-f]{64}$/) },
      ]);
      expect(first.record.metrics).toMatchObject({ evalExamples: 2 });
      expect(ledger.trim().split("\n")).toHaveLength(2);
      expect(readdirSync(join(resultsDir, "smoke")).every((n) => n.endsWith("-heldout.json"))).toBe(true);
    });
  });
});
