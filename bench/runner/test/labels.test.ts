import { join } from "node:path";
import { CATALOG, createCatalogRegistry } from "@koda/core";
import { describe, expect, it } from "vitest";
import { INTENT_LABELS, LATER_OPERATIONS, RESERVED_LABELS } from "../src/labels.js";
import { loadVocabularies } from "../src/vocabulary.js";
import { REPO_ROOT, tempDir } from "./helpers.js";

describe("labels", () => {
  it("are exactly the catalog operations of the freeze plus reserved labels plus unsupported", () => {
    const expected = new Set([...CATALOG.map((op) => op.id).filter((id) => !LATER_OPERATIONS.includes(id)), ...RESERVED_LABELS, "unsupported"]);
    expect(new Set(INTENT_LABELS)).toEqual(expected);
    expect(INTENT_LABELS).toHaveLength(expected.size);
  });

  it("the catalog builds a valid registry", () => {
    expect(createCatalogRegistry().size).toBe(CATALOG.length);
  });
});

describe("loadVocabularies", () => {
  it("loads the fixture vocabularies", () => {
    const { byId, files } = loadVocabularies(join(REPO_ROOT, "bench", "fixtures", "vocabularies"));
    expect([...byId.keys()]).toEqual(["game", "utils", "webapi"]);
    expect(files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256))).toBe(true);
    expect(byId.get("game")?.symbols.length).toBeGreaterThan(40);
  });

  it("rejects duplicates and invalid symbols", () => {
    const dup = tempDir({ "v.json": JSON.stringify({ symbols: [{ name: "A", kind: "class" }, { name: "A", kind: "class" }] }) });
    expect(() => loadVocabularies(dup)).toThrow(/duplicate/);
    const bad = tempDir({ "v.json": JSON.stringify({ symbols: [{ name: "not valid", kind: "class" }] }) });
    expect(() => loadVocabularies(bad)).toThrow(/identifier/);
    const kind = tempDir({ "v.json": JSON.stringify({ symbols: [{ name: "A", kind: "widget" }] }) });
    expect(() => loadVocabularies(kind)).toThrow(/kind/);
  });
});
