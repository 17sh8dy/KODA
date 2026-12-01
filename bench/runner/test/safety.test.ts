import { join } from "node:path";
import { APPROACHES, CATALOG, createInterpreter, DEFAULT_PIPELINE } from "@koda/core";
import { describe, expect, it } from "vitest";
import { loadDataset } from "../src/dataset.js";
import { editorFor } from "../src/suites/nlu.js";
import { loadVocabularies } from "../src/vocabulary.js";
import { REPO_ROOT } from "./helpers.js";

const vocabularies = loadVocabularies(join(REPO_ROOT, "bench", "fixtures", "vocabularies")).byId;
const examples = ["train", "dev", "extensibility"].flatMap(
  (split) => loadDataset(join(REPO_ROOT, "bench", "datasets", "instructions", split)).examples,
);
const writes = new Set(CATALOG.filter((op) => op.effect === "write").map((op) => op.id));

describe("safety invariant across every development example", () => {
  it.each(Object.entries(APPROACHES))("approach %s never executes a write", (_id, config) => {
    let checked = 0;
    const interpreters = new Map<string, ReturnType<typeof createInterpreter>>();
    for (const example of examples) {
      const id = example.context?.vocabulary ?? "";
      let interpreter = interpreters.get(id);
      if (!interpreter) {
        const vocabulary = id ? vocabularies.get(id) : undefined;
        interpreter = createInterpreter({ config, ...(vocabulary ? { vocabulary } : {}) });
        interpreters.set(id, interpreter);
      }
      const r = interpreter.interpret(example.text, editorFor(example));
      if (r.steps.some((s) => writes.has(s.operation))) {
        expect(r.decision.disposition, example.id).not.toBe("execute");
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  it("ships the calibrated configuration", () => {
    expect(DEFAULT_PIPELINE.id).toBe("E-calibrated");
  });
});
