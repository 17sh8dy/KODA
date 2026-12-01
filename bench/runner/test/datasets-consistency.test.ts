import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadDataset } from "../src/dataset.js";
import { loadVocabularies } from "../src/vocabulary.js";
import { REPO_ROOT } from "./helpers.js";

const DATASETS = join(REPO_ROOT, "bench", "datasets", "instructions");
const vocabularies = loadVocabularies(join(REPO_ROOT, "bench", "fixtures", "vocabularies")).byId;

describe.each(["train", "dev", "extensibility"])("development dataset %s", (split) => {
  const { examples } = loadDataset(join(DATASETS, split));

  it("references existing vocabularies", () => {
    for (const e of examples) {
      if (e.context?.vocabulary) expect(vocabularies.has(e.context.vocabulary), e.id).toBe(true);
    }
  });

  it("uses gold targets that exist in the vocabulary (unless the example expects clarification)", () => {
    for (const e of examples) {
      const vocab = e.context?.vocabulary ? vocabularies.get(e.context.vocabulary) : undefined;
      if (!vocab || e.expect === "clarify") continue;
      const names = new Set(vocab.symbols.map((s) => (s.container ? `${s.container}.${s.name}` : s.name)));
      for (const step of e.steps ?? []) {
        const target = step.slots?.target;
        if (target && !target.startsWith("$")) expect(names.has(target), `${e.id}: ${target}`).toBe(true);
      }
    }
  });

  it("uses well-formed step references", () => {
    for (const e of examples) {
      (e.steps ?? []).forEach((step, i) => {
        for (const value of Object.values(step.slots ?? {})) {
          const ref = /^\$(\d+)\.\w+$/.exec(value);
          if (ref) expect(Number(ref[1]), e.id).toBeLessThanOrEqual(i);
          else if (value.startsWith("$")) expect(["$selection", "$file"], e.id).toContain(value);
        }
      });
    }
  });
});

it("keeps the reserved delete_symbol label out of train and dev", () => {
  for (const split of ["train", "dev"]) {
    for (const e of loadDataset(join(DATASETS, split)).examples) {
      expect(e.intent, e.id).not.toBe("delete_symbol");
      for (const s of e.steps ?? []) expect(s.operation, e.id).not.toBe("delete_symbol");
    }
  }
});
