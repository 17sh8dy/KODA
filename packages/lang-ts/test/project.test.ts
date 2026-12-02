import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createTsProject } from "../src/index.js";

const REPO = resolve(import.meta.dirname, "..", "..", "..");
const fixture = (name: string) => join(REPO, "bench", "fixtures", "projects", name);
const vocabularyJson = (name: string) =>
  JSON.parse(readFileSync(join(REPO, "bench", "fixtures", "vocabularies", `${name}.json`), "utf8")) as {
    symbols: { name: string; kind: string; container?: string; file?: string }[];
  };
const key = (s: { name: string; kind: string; container?: string; file?: string }) =>
  `${s.container ? `${s.container}.` : ""}${s.name}|${s.kind}|${s.file ?? ""}`;

const game = createTsProject(fixture("game"));

describe("symbol extraction", () => {
  it.each(["game", "webapi", "utils"])("matches the %s fixture vocabulary exactly", (name) => {
    const project = name === "game" ? game : createTsProject(fixture(name));
    const extracted = project.vocabulary().symbols.map(key).sort();
    const expected = vocabularyJson(name).symbols.map(key).sort();
    expect(extracted).toEqual(expected);
  });

  it("has no diagnostics in the clean fixtures", () => {
    expect(game.diagnostics()).toEqual([]);
  });
});

describe("navigation", () => {
  it("finds the definition", () => {
    expect(game.definition("Player.takeDamage")).toMatchObject({ file: "src/player/Player.ts", line: 13, column: 3 });
    expect(game.definition("Nope")).toBeUndefined();
  });

  it("finds usages across files, excluding the declaration", () => {
    const refs = game.references("Player.takeDamage");
    expect(refs).toEqual([
      { file: "src/enemies/Enemy.ts", line: 8, column: 12, preview: "target.takeDamage(calculateDamage(10, 2));" },
    ]);
    const clampRefs = game.references("clamp").map((r) => `${r.file}:${r.line}`);
    expect(clampRefs).toEqual(expect.arrayContaining(["src/player/Player.ts:14", "src/player/Player.ts:18", "src/util/math.ts:6"]));
    expect(clampRefs).not.toContain("src/util/math.ts:1");
  });

  it("maps a position to the symbol there", () => {
    expect(game.symbolAt("src/player/Player.ts", 14, 5)).toBe("Player.takeDamage"); // inside the body
    expect(game.symbolAt("src/enemies/Enemy.ts", 8, 14)).toBe("Player.takeDamage"); // on a call
    expect(game.symbolAt("src/player/Player.ts", 7, 3)).toBe("Player.health");
    expect(game.symbolAt("src/player/Player.ts", 1, 1)).toBeUndefined();
  });
});

describe("facts", () => {
  it("describes a method from compiler data", () => {
    const f = game.facts("Player.takeDamage")!;
    expect(f).toMatchObject({
      qualifiedName: "Player.takeDamage",
      kind: "method",
      exported: true,
      returnType: "void",
      parameters: [{ name: "amount", type: "number", optional: false }],
      doc: "Applies damage after armor.",
      calls: ["calculateDamage", "clamp"],
      callers: ["Enemy.attack"],
      writes: ["Player.health"],
      isAsync: false,
    });
    expect(f.signature).toBe("(amount: number): void");
  });

  it("describes classes, fields and async functions", () => {
    expect(game.facts("Player")).toMatchObject({ kind: "class", members: ["health", "maxHealth", "speed", "inventory", "takeDamage", "heal", "move", "jump"] });
    expect(game.facts("Player.speed")).toMatchObject({ kind: "field", signature: "number" });
    expect(game.facts("EnemySpawner.spawnWave")).toMatchObject({ calls: ["Enemy", "randomRange"] });
    const utils = createTsProject(fixture("utils"));
    expect(utils.facts("retry")).toMatchObject({ isAsync: true, calls: ["sleep"] });
  });
});

describe("conventions", () => {
  it("detects the fixture project's style", () => {
    expect(game.conventions()).toEqual({
      files: 22,
      quotes: "double",
      semicolons: "always",
      indentation: "2 spaces",
      classNames: "PascalCase",
      functionNames: "camelCase",
      testFramework: "none",
    });
  });
});

describe("incremental updates and projects without tsconfig", () => {
  const dir = mkdtempSync(join(tmpdir(), "koda-lang-ts-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("scans the folder, reports diagnostics and picks up edits", () => {
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src", "a.ts"), "export function one(): number { return 1; }\n");
    writeFileSync(join(dir, "package.json"), JSON.stringify({ devDependencies: { vitest: "1.0.0" } }));
    const project = createTsProject(dir);
    expect(project.vocabulary().symbols.map((s) => s.name)).toEqual(["one"]);
    expect(project.conventions().testFramework).toBe("vitest");

    writeFileSync(join(dir, "src", "b.ts"), 'import { one } from "./a";\nexport const two: string = one();\n');
    project.updateFile(join(dir, "src", "b.ts"));
    expect(project.vocabulary().symbols.map((s) => s.name)).toEqual(["one", "two"]);
    expect(project.references("one").map((r) => r.file)).toEqual(["src/b.ts", "src/b.ts"]);
    expect(project.diagnostics("src/b.ts").map((d) => d.code)).toEqual([2322]);

    project.updateFile(join(dir, "src", "b.ts"), "export const two = 2;\n");
    expect(project.diagnostics("src/b.ts")).toEqual([]);
  });
});
