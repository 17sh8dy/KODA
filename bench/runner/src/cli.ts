#!/usr/bin/env node
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { formatSummary, listSuites, runBenchmark } from "./run.js";

const USAGE = `usage: npm run bench -- <suite...> | --all [options]

  --all            run every suite in bench/suites
  --seed N         seed for noise/sampling (default 0)
  --results-dir    where records are written (default bench/results)
  --details        also write per-example rows (development data only)
  --heldout        evaluate on the protected held-out set (aggregate output only)
  --heldout-dir    held-out location (otherwise KODA_HELDOUT_DIR)`;

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      all: { type: "boolean", default: false },
      seed: { type: "string" },
      "results-dir": { type: "string" },
      details: { type: "boolean", default: false },
      heldout: { type: "boolean", default: false },
      "heldout-dir": { type: "string" },
      help: { type: "boolean", default: false },
    },
  });
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const suites = values.all ? listSuites(repoRoot) : positionals;
  if (values.help || suites.length === 0 || (values.all && positionals.length > 0)) {
    console.error(USAGE);
    return values.help ? 0 : 2;
  }
  if (values["heldout-dir"] !== undefined && !values.heldout) {
    console.error("--heldout-dir has no effect without --heldout; refusing to guess.");
    return 2;
  }
  if (values.details && values.heldout) {
    console.error("--details is not available for held-out runs (aggregate output only).");
    return 2;
  }
  const seed = values.seed === undefined ? 0 : Number(values.seed);
  if (!Number.isSafeInteger(seed)) {
    console.error("--seed must be an integer");
    return 2;
  }

  for (const suite of suites) {
    const { record, recordPath, detailsPath } = runBenchmark({
      suite,
      repoRoot,
      seed,
      details: values.details,
      ...(values["results-dir"] ? { resultsDir: resolve(values["results-dir"]) } : {}),
      ...(values.heldout ? { heldout: { dirFlag: values["heldout-dir"], dirEnv: process.env.KODA_HELDOUT_DIR } } : {}),
    });
    console.log(formatSummary(record, recordPath));
    if (detailsPath) console.log(`details      ${detailsPath}`);
    console.log("");
  }
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
