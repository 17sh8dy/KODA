import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DatasetError, loadDataset, validateExample } from "../src/index.js";
import { REPO_ROOT, jsonl, tempDir } from "./helpers.js";

const good = { id: "a", text: "make a function", intent: "create_function" };

describe("validateExample", () => {
  it("accepts a valid example with and without tags", () => {
    expect(validateExample(good)).toEqual([]);
    expect(validateExample({ ...good, tags: ["misspelled"] })).toEqual([]);
  });

  it("accepts v2 fields: steps, context, expect", () => {
    expect(
      validateExample({
        id: "a",
        text: "make a Quest class and give it a complete method",
        intent: "create_class",
        context: { vocabulary: "game", selection: "Player.heal" },
        steps: [
          { operation: "create_class", slots: { name: "Quest" } },
          { operation: "add_method", slots: { target: "$1.class", name: "complete" } },
        ],
        expect: "preview",
      }),
    ).toEqual([]);
    expect(validateExample({ id: "u", text: "order pizza", intent: "unsupported", expect: "refuse" })).toEqual([]);
  });

  it.each([
    ["intent differing from first step", { ...good, steps: [{ operation: "create_class" }] }],
    ["empty steps", { ...good, steps: [] }],
    ["unknown step field", { ...good, steps: [{ operation: "create_function", args: {} }] }],
    ["unsupported as a step", { ...good, intent: "unsupported", steps: [{ operation: "unsupported" }] }],
    ["non-string slot", { ...good, steps: [{ operation: "create_function", slots: { name: 3 } }] }],
    ["bad expect", { ...good, expect: "maybe" }],
    ["unsupported expecting preview", { ...good, intent: "unsupported", expect: "preview" }],
    ["unknown context field", { ...good, context: { project: "game" } }],
    ["empty context value", { ...good, context: { vocabulary: "" } }],
  ])("rejects v2 problem: %s", (_label, value) => {
    expect(validateExample(value).length).toBeGreaterThan(0);
  });

  it.each([
    ["non-object", [1]],
    ["missing id", { text: "x", intent: "create_function" }],
    ["empty text", { ...good, text: "  " }],
    ["unknown label", { ...good, intent: "make_coffee" }],
    ["unknown field", { ...good, intnet: "create_function" }],
    ["bad tags", { ...good, tags: "misspelled" }],
  ])("rejects %s", (_label, value) => {
    expect(validateExample(value).length).toBeGreaterThan(0);
  });
});

describe("loadDataset", () => {
  it("loads the repository's development sets", () => {
    for (const split of ["train", "dev"]) {
      const dataset = loadDataset(join(REPO_ROOT, "bench", "datasets", "instructions", split));
      expect(dataset.examples.length).toBeGreaterThan(0);
      expect(dataset.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256))).toBe(true);
    }
  });

  it("loads files in name order and hashes each", () => {
    const dir = tempDir({ "b.jsonl": jsonl({ ...good, id: "b" }), "a.jsonl": jsonl(good), "skip.txt": "x" });
    const dataset = loadDataset(dir);
    expect(dataset.files.map((f) => f.name)).toEqual(["a.jsonl", "b.jsonl"]);
    expect(dataset.examples.map((e) => e.id)).toEqual(["a", "b"]);
  });

  it("reports problems by file and line without quoting example text", () => {
    const secret = "SECRET-INSTRUCTION-TEXT";
    const dir = tempDir({
      "x.jsonl": [JSON.stringify({ ...good, text: secret, intent: "bogus" }), "{not json", JSON.stringify(good), JSON.stringify(good)].join("\n"),
    });
    try {
      loadDataset(dir);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(DatasetError);
      const message = (error as Error).message;
      expect(message).toContain("x.jsonl:1");
      expect(message).toContain("x.jsonl:2: not valid JSON");
      expect(message).toContain("x.jsonl:4: duplicate id");
      expect(message).not.toContain(secret);
    }
  });

  it("rejects a directory without .jsonl files", () => {
    expect(() => loadDataset(tempDir({ "readme.md": "" }))).toThrow(DatasetError);
  });
});
