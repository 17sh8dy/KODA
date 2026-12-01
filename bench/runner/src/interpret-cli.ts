#!/usr/bin/env node
/**
 * Debugging tool: shows how Koda interprets one instruction, stage by stage.
 * Note for held-out authors: write your held-out examples before using this (docs/heldout-dataset.md).
 */
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { APPROACHES, createInterpreter } from "@koda/core";
import { loadVocabularies } from "./vocabulary.js";

const USAGE = `usage: npm run interpret -- "<instruction>" [--vocab game|webapi|utils] [--selection Name] [--file path] [--approach A|B|C|D|E|shipped]`;

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      vocab: { type: "string" },
      selection: { type: "string" },
      file: { type: "string" },
      approach: { type: "string", default: "shipped" },
      json: { type: "boolean", default: false },
    },
  });
  const text = positionals.join(" ").trim();
  const config = APPROACHES[values.approach as keyof typeof APPROACHES];
  if (!text || !config) {
    console.error(USAGE);
    return 2;
  }
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const vocabulary = values.vocab
    ? loadVocabularies(join(repoRoot, "bench", "fixtures", "vocabularies")).byId.get(values.vocab)
    : undefined;
  if (values.vocab && !vocabulary) {
    console.error(`Unknown vocabulary "${values.vocab}"`);
    return 2;
  }
  const result = createInterpreter({ config, ...(vocabulary ? { vocabulary } : {}) }).interpret(text, {
    ...(values.selection ? { selection: values.selection } : {}),
    ...(values.file ? { file: values.file } : {}),
  });
  if (values.json) {
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }
  console.log(`${result.decision.disposition.toUpperCase()}  (confidence ${result.confidence}, margin ${result.margin}; pipeline ${config.id})`);
  for (const step of result.steps) {
    console.log(`  ${step.id} ${step.operation}  score ${step.score}${step.runnerUp ? ` (runner-up ${step.runnerUp})` : ""}`);
    for (const [name, slot] of Object.entries(step.slots)) console.log(`     ${name}: ${JSON.stringify(slot)}`);
  }
  if (result.clarification) console.log(`  ? ${result.clarification.question} ${result.clarification.choices.join(" | ")}`);
  if (result.unresolved.length > 0) console.log(`  unresolved: ${result.unresolved.join(", ")}`);
  console.log("  trace:");
  for (const line of result.trace) console.log(`    ${line}`);
  return 0;
}

process.exitCode = main();
