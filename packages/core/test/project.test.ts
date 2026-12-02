import { describe, expect, it } from "vitest";
import {
  APPROACHES,
  createInterpreter,
  ERROR_CATALOG,
  executeReadOnly,
  explainDiagnostic,
  explainSymbol,
  type ProjectModel,
  type SymbolFacts,
} from "../src/index.js";

const FACTS: SymbolFacts = {
  qualifiedName: "Player.takeDamage",
  kind: "method",
  location: { file: "src/Player.ts", line: 13, column: 3 },
  exported: true,
  signature: "(amount: number): void",
  parameters: [{ name: "amount", type: "number", optional: false }],
  returnType: "void",
  isAsync: false,
  doc: "Applies damage after armor.",
  members: [],
  extends: [],
  implements: [],
  calls: ["calculateDamage", "clamp"],
  callers: ["Enemy.attack"],
  writes: ["Player.health"],
};

describe("explainSymbol", () => {
  it("states only compiler facts, one sentence per fact", () => {
    expect(explainSymbol(FACTS)).toEqual({
      title: "Player.takeDamage",
      lines: [
        "`Player.takeDamage` is a method of `Player` (src/Player.ts:13).",
        'Its documentation says: "Applies damage after armor."',
        "It takes amount: number and returns void.",
        "It calls `calculateDamage` and `clamp`.",
        "It changes `Player.health`.",
        "It is called by `Enemy.attack`.",
      ],
    });
  });

  it("says so when there are no callers or calls", () => {
    const lines = explainSymbol({ ...FACTS, doc: undefined as never, calls: [], callers: [], writes: [] }).lines;
    expect(lines).toContain("It calls no other symbols of this project.");
    expect(lines).toContain("Nothing in this project calls it.");
    expect(lines.join(" ")).not.toMatch(/documentation|changes/);
  });

  it("describes classes by members and heritage", () => {
    const lines = explainSymbol({ ...FACTS, qualifiedName: "Player", kind: "class", members: ["health", "heal"], extends: ["Entity"], callers: ["spawn"] }).lines;
    expect(lines).toEqual(expect.arrayContaining(["It extends `Entity`.", "It has 2 members: `health` and `heal`.", "It is constructed in `spawn`."]));
  });
});

describe("error catalog", () => {
  it("covers the common TypeScript errors with title, explanation and fix", () => {
    expect(Object.keys(ERROR_CATALOG).length).toBeGreaterThanOrEqual(40);
    for (const entry of Object.values(ERROR_CATALOG)) {
      expect(entry.title.length).toBeGreaterThan(5);
      expect(entry.explanation.length).toBeGreaterThan(20);
      expect(entry.fix.length).toBeGreaterThan(10);
    }
  });

  it("always keeps the compiler message and marks uncurated codes", () => {
    const loc = { file: "a.ts", line: 1, column: 1 };
    expect(explainDiagnostic({ code: 2322, category: "error", message: "Type 'string' is not assignable to type 'number'.", location: loc })).toMatchObject({
      title: "TS2322: Type is not assignable",
      compilerMessage: "Type 'string' is not assignable to type 'number'.",
      curated: true,
    });
    expect(explainDiagnostic({ code: 9999, category: "error", message: "odd", location: loc })).toEqual({
      code: 9999,
      location: loc,
      compilerMessage: "odd",
      title: "TS9999",
      curated: false,
    });
  });
});

describe("executeReadOnly", () => {
  const vocabulary = {
    id: "fake",
    symbols: [
      { name: "Player", kind: "class" as const, file: "src/Player.ts" },
      { name: "takeDamage", kind: "method" as const, container: "Player" },
    ],
  };
  const model: ProjectModel = {
    vocabulary: () => vocabulary,
    definition: (q) => (q === "Player.takeDamage" ? FACTS.location : q === "Player" ? { file: "src/Player.ts", line: 1, column: 14 } : undefined),
    references: (q) => (q === "Player.takeDamage" ? [{ file: "src/Enemy.ts", line: 8, column: 12 }] : []),
    facts: (q) => (q === "Player.takeDamage" ? FACTS : undefined),
    diagnostics: (file) =>
      file === "src/Player.ts" || file === undefined ? [{ code: 2322, category: "error", message: "bad", location: { file: "src/Player.ts", line: 14, column: 5 } }] : [],
    symbolAt: (_f, line) => (line >= 13 && line <= 15 ? "Player.takeDamage" : undefined),
    conventions: () => {
      throw new Error("unused");
    },
  };
  const koda = createInterpreter({ config: APPROACHES.shipped, vocabulary });

  it("finds usages and definitions", () => {
    expect(executeReadOnly(koda.interpret("who calls takeDamage"), model)).toEqual([
      { step: "s1", kind: "locations", title: "1 usage of `Player.takeDamage`", locations: [{ file: "src/Enemy.ts", line: 8, column: 12 }] },
    ]);
    expect(executeReadOnly(koda.interpret("go to takeDamage"), model)[0]).toMatchObject({ kind: "locations", locations: [FACTS.location] });
  });

  it("explains code and errors", () => {
    expect(executeReadOnly(koda.interpret("explain takeDamage"), model)[0]).toMatchObject({ kind: "explanation", title: "Player.takeDamage" });
    const editor = { selection: "Player.takeDamage", file: "src/Player.ts" };
    expect(executeReadOnly(koda.interpret("what does this error mean", editor), model, { file: "src/Player.ts", line: 14 })[0]).toMatchObject({
      kind: "diagnostics",
      title: "1 problem on line 14",
    });
    expect(executeReadOnly(koda.interpret("why is takeDamage failing"), model)[0]).toMatchObject({ kind: "diagnostics", title: "1 problem in `Player.takeDamage`" });
  });

  it("runs multi-step read plans", () => {
    const results = executeReadOnly(koda.interpret("explain takeDamage and then find its usages"), model);
    expect(results.map((r) => r.kind)).toEqual(["explanation", "locations"]);
  });

  it("never runs anything that is not an execute decision", () => {
    expect(executeReadOnly(koda.interpret("rename takeDamage to hurt"), model)).toEqual([]);
    expect(executeReadOnly(koda.interpret("explain it"), model)).toEqual([]);
  });
});
