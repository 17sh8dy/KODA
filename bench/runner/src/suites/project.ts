import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { APPROACHES, createInterpreter, ERROR_CATALOG, executeReadOnly, type Location, type StepResult } from "@koda/core";
import { createTsProject, type TsProject } from "@koda/lang-ts";
import { percentile, ratio, round } from "../metrics.js";
import { createRng } from "../noise.js";
import { generateProject } from "../synthetic.js";
import { editorFor } from "./nlu.js";
import type { Suite, SuiteContext } from "./types.js";

const projectsDir = (context: SuiteContext) => join(context.repoRoot, "bench", "fixtures", "projects");
const symbolKey = (s: { name: string; kind: string; container?: string; file?: string }) =>
  `${s.container ? `${s.container}.` : ""}${s.name}|${s.kind}|${s.file ?? ""}`;

/** Extracted symbols vs. the hand-written fixture vocabularies. */
export const modelSymbolsSuite: Suite = {
  kind: "model-symbols",
  run(context) {
    let expectedTotal = 0;
    let extractedTotal = 0;
    let matched = 0;
    const timings: Record<string, number> = {};
    for (const [id, vocabulary] of [...context.vocabularies.entries()].sort()) {
      const t0 = performance.now();
      const extracted = new Set(createTsProject(join(projectsDir(context), id)).vocabulary().symbols.map(symbolKey));
      timings[`extract.${id}Ms`] = round(performance.now() - t0, 1);
      const expected = new Set(vocabulary.symbols.map(symbolKey));
      expectedTotal += expected.size;
      extractedTotal += extracted.size;
      for (const k of expected) if (extracted.has(k)) matched++;
    }
    return {
      metrics: { projects: context.vocabularies.size, expectedSymbols: expectedTotal, extractedSymbols: extractedTotal, precision: ratio(matched, extractedTotal), recall: ratio(matched, expectedTotal) },
      timings,
    };
  },
};

const READ_OPS = new Set(["find_usages", "find_definition", "explain_code"]);
const sameLocations = (a: readonly Location[], b: readonly Location[]) =>
  a.length === b.length && a.every((x, i) => x.file === b[i]!.file && x.line === b[i]!.line && x.column === b[i]!.column);

/**
 * Instructions executed end to end against the real fixture projects, compared with an oracle that
 * queries the project model directly for the gold target.
 */
export const navigationSuite: Suite = {
  kind: "navigation",
  run(context) {
    const projects = new Map<string, TsProject>();
    const projectFor = (id: string) => {
      let p = projects.get(id);
      if (!p) projects.set(id, (p = createTsProject(join(projectsDir(context), id))));
      return p;
    };
    let considered = 0;
    let executed = 0;
    let matched = 0;
    let wrongResults = 0;
    const latencies: number[] = [];
    for (const example of context.evaluation.examples) {
      const id = example.context?.vocabulary;
      const steps = example.steps ?? [];
      if (!id || steps.length === 0 || !steps.every((s) => READ_OPS.has(s.operation)) || example.expect === "clarify") continue;
      considered++;
      const project = projectFor(id);
      const koda = createInterpreter({ config: APPROACHES.shipped, vocabulary: project.vocabulary() });
      const t0 = performance.now();
      const results = executeReadOnly(koda.interpret(example.text, editorFor(example)), project);
      latencies.push(performance.now() - t0);
      if (results.length === 0) continue; // not executed (asked for clarification)
      executed++;

      // Oracle: query the model directly for the gold targets.
      const goldTargets: string[] = [];
      const oracle: StepResult[] = steps.map((g, i) => {
        const t = g.slots?.target ?? "";
        const ref = /^\$(\d+)\./.exec(t);
        const target = t === "$selection" ? (example.context?.selection ?? "") : ref ? (goldTargets[Number(ref[1]) - 1] ?? "") : t;
        goldTargets.push(target);
        const step = `s${i + 1}`;
        if (g.operation === "find_usages") return { step, kind: "locations", title: "", locations: project.references(target) };
        if (g.operation === "find_definition") {
          const def = project.definition(target);
          return { step, kind: "locations", title: "", locations: def ? [def] : [] };
        }
        return { step, kind: "explanation", title: target, lines: [] };
      });
      const ok =
        results.length === oracle.length &&
        results.every((r, i) => {
          const o = oracle[i]!;
          if (r.kind !== o.kind) return false;
          if (r.kind === "locations" && o.kind === "locations") return sameLocations(r.locations, o.locations);
          return r.kind === "explanation" && r.title === o.title;
        });
      if (ok) matched++;
      else wrongResults++;
    }
    return {
      metrics: { considered, executed, coverage: ratio(executed, considered), resultMatchRate: ratio(matched, executed), wrongResults },
      timings: { perInstructionP50Ms: round(percentile(latencies, 50), 3), perInstructionP95Ms: round(percentile(latencies, 95), 3) },
    };
  },
};

/**
 * Seeded corpus of broken files (bench/fixtures/errors). Each line that should produce an error
 * carries a trailing `// @expect <code>` comment.
 */
export const errorExplanationsSuite: Suite = {
  kind: "error-explanations",
  run(context) {
    const dir = join(context.repoRoot, "bench", "fixtures", "errors");
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts")).sort();
    const expected: { file: string; line: number; code: number }[] = [];
    for (const f of files) {
      readFileSync(join(dir, f), "utf8")
        .split(/\r?\n/)
        .forEach((text, i) => {
          const m = /\/\/ @expect (\d+)/.exec(text);
          if (m) expected.push({ file: f, line: i + 1, code: Number(m[1]) });
        });
    }
    const t0 = performance.now();
    const project = createTsProject(dir, { files: files.map((f) => join(dir, f).replace(/\\/g, "/")) });
    const diagnostics = project.diagnostics();
    const ms = performance.now() - t0;
    const found = expected.filter((e) => diagnostics.some((d) => d.location.file === e.file && d.location.line === e.line && d.code === e.code)).length;
    const unexpected = diagnostics.filter((d) => !expected.some((e) => e.file === d.location.file && e.line === d.location.line)).length;
    return {
      metrics: {
        files: files.length,
        expectedErrors: expected.length,
        expectedFound: ratio(found, expected.length),
        reportedDiagnostics: diagnostics.length,
        unexpectedDiagnostics: unexpected,
        distinctCodes: new Set(diagnostics.map((d) => d.code)).size,
        catalogCoverage: ratio(diagnostics.filter((d) => d.code in ERROR_CATALOG).length, diagnostics.length),
      },
      timings: { diagnosticsMs: round(ms, 1) },
    };
  },
};

/** Indexing and query performance on seeded synthetic projects (written to a temp folder). */
export const scaleSuite: Suite = {
  kind: "scale",
  run(context) {
    const sizes = (context.config.sizes as number[] | undefined) ?? [1000];
    const metrics: Record<string, number> = {};
    const timings: Record<string, number> = {};
    for (const size of sizes) {
      const dir = mkdtempSync(join(tmpdir(), "koda-scale-"));
      try {
        generateProject(dir, size, context.seed + size);
        const heapBefore = process.memoryUsage().heapUsed;
        const t0 = performance.now();
        const project = createTsProject(dir);
        const symbols = project.vocabulary().symbols.length;
        const indexMs = performance.now() - t0;
        const t1 = performance.now();
        const diagnostics = project.diagnostics().length;
        const diagnosticsMs = performance.now() - t1;
        const rng = createRng(context.seed);
        const queries: number[] = [];
        let referenceCount = 0;
        for (let q = 0; q < 25; q++) {
          const target = `Module${Math.floor(rng() * size)}.compute`;
          const tq = performance.now();
          referenceCount += project.references(target).length;
          queries.push(performance.now() - tq);
        }
        const heapMb = (process.memoryUsage().heapUsed - heapBefore) / 1048576;
        metrics[`files${size}.symbols`] = symbols;
        metrics[`files${size}.diagnostics`] = diagnostics;
        metrics[`files${size}.sampledReferences`] = referenceCount;
        timings[`files${size}.indexMs`] = round(indexMs, 1);
        timings[`files${size}.fullDiagnosticsMs`] = round(diagnosticsMs, 1);
        timings[`files${size}.referencesP50Ms`] = round(percentile(queries, 50), 2);
        timings[`files${size}.referencesP95Ms`] = round(percentile(queries, 95), 2);
        timings[`files${size}.heapGrowthMb`] = round(heapMb, 1);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
    return { metrics, timings };
  },
};
