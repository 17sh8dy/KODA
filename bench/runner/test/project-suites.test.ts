import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runBenchmark } from "../src/index.js";
import { generateProject } from "../src/synthetic.js";
import { REPO_ROOT, tempDir } from "./helpers.js";

describe("synthetic project generator", () => {
  it("is deterministic for a seed", () => {
    const a = tempDir();
    const b = tempDir();
    generateProject(a, 20, 7);
    generateProject(b, 20, 7);
    const files = readdirSync(join(a, "src")).sort();
    expect(files).toHaveLength(20);
    for (const f of files) expect(readFileSync(join(a, "src", f), "utf8")).toBe(readFileSync(join(b, "src", f), "utf8"));
  });
});

describe("project suites", () => {
  it("extracts exactly the fixture vocabularies", () => {
    const { record } = runBenchmark({ suite: "model-symbols", repoRoot: REPO_ROOT, resultsDir: tempDir() });
    expect(record.metrics).toMatchObject({ precision: 1, recall: 1, expectedSymbols: 141 });
  });

  it("navigation results equal the compiler oracle", () => {
    const { record } = runBenchmark({ suite: "navigation", repoRoot: REPO_ROOT, resultsDir: tempDir() });
    expect(record.metrics).toMatchObject({ resultMatchRate: 1, wrongResults: 0 });
    expect(record.metrics.executed as number).toBeGreaterThan(10);
  });

  it("finds every seeded error", () => {
    const { record } = runBenchmark({ suite: "error-explanations", repoRoot: REPO_ROOT, resultsDir: tempDir() });
    expect(record.metrics).toMatchObject({ expectedFound: 1, unexpectedDiagnostics: 0 });
  });
});
