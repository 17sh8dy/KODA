#!/usr/bin/env node
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { formatSummary, runBenchmark } from "./run.js";

const USAGE = `usage: npm run bench -- <suite> [--seed N] [--results-dir DIR] [--heldout [--heldout-dir DIR]]

  --heldout        evaluate on the protected held-out set (aggregate output only)
  --heldout-dir    held-out location (otherwise KODA_HELDOUT_DIR)`;

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      seed: { type: "string" },
      "results-dir": { type: "string" },
      heldout: { type: "boolean", default: false },
      "heldout-dir": { type: "string" },
      help: { type: "boolean", default: false },
    },
  });
  const suite = positionals[0];
  if (values.help || !suite || positionals.length > 1) {
    console.error(USAGE);
    return values.help ? 0 : 2;
  }
  if (values["heldout-dir"] !== undefined && !values.heldout) {
    console.error("--heldout-dir has no effect without --heldout; refusing to guess.");
    return 2;
  }
  const seed = values.seed === undefined ? 0 : Number(values.seed);
  if (!Number.isSafeInteger(seed)) {
    console.error("--seed must be an integer");
    return 2;
  }

  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const { record, recordPath } = runBenchmark({
    suite,
    repoRoot,
    seed,
    ...(values["results-dir"] ? { resultsDir: resolve(values["results-dir"]) } : {}),
    ...(values.heldout
      ? { heldout: { dirFlag: values["heldout-dir"], dirEnv: process.env.KODA_HELDOUT_DIR } }
      : {}),
  });
  console.log(formatSummary(record, recordPath));
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
