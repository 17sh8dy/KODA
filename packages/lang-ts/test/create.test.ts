import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyChangeset, createCatalogRegistry, createInterpreter, prepareRequest, prepareRequests, proposeSequence, type Vocabulary } from "@koda/core";
import { afterAll, describe, expect, it } from "vitest";
import { createTsProject } from "../src/index.js";

const dirs: string[] = [];
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const registry = createCatalogRegistry();

/** The whole path from a sentence to the resulting file, as the extension runs it. */
function workspace(files: Record<string, string>, currentFile?: string) {
  const dir = mkdtempSync(join(tmpdir(), "koda-create-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  const project = createTsProject(dir);
  return (request: string) => {
    const interpret = (text: string, vocabulary: Vocabulary) => createInterpreter({ vocabulary }).interpret(text);
    const { proposal: p } = proposeSequence(prepareRequests(request), interpret, project, (o) => registry.get(o)?.effect === "write", currentFile ? { currentFile } : {});
    if (!p) return { refused: "no proposal" };
    if (!p.ok) return { refused: p.reason };
    const applied = applyChangeset(p.changeset, new Map(Object.entries(files)));
    if (!applied.ok) throw new Error(applied.error.message);
    if (applied.changes.length > 1) return { files: Object.fromEntries(applied.changes.map((c) => [c.path, c.after!])), errors: p.verification?.introduced.map((d) => d.message) };
    return { path: applied.changes[0]!.path, text: applied.changes[0]!.after!, errors: p.verification?.introduced.map((d) => d.message) };
  };
}

const TS = {
  "src/enemies/Enemy.ts": `import type { Vec } from "../math.js";

export abstract class Enemy {
  health = 10;
  speed = 1; // units

  constructor(readonly at: Vec) {}

  abstract attack(target: Vec): Promise<boolean>;
}
`,
  "src/math.ts": "export interface Vec {\n  x: number;\n}\n",
  "src/Damageable.ts": "export interface Damageable {\n  hit(amount: number): void;\n}\n",
  "src/Player.ts": "export class Player {}\n",
};

describe("creating TypeScript", () => {
  const ask = workspace(TS, "src/Player.ts");

  it("writes a class with the members and imports its base and interface require", () => {
    const boss = ask("create a class called Boss that extends enemy and implements Damageable in src/enemies");
    expect(boss).toMatchObject({ path: "src/enemies/Boss.ts", errors: [] });
    expect(boss.text).toContain('import type { Damageable } from "../Damageable.js";');
    expect(boss.text).toContain("export class Boss extends Enemy implements Damageable {");
    expect(boss.text).toContain("hit(amount: number): void {");
    expect(boss.text).toContain("attack(target: Vec): Promise<boolean> {");
    expect(ask("create a class Weapon")).toEqual({ path: "src/Weapon.ts", text: "export class Weapon {}\n", errors: [] });
  });

  it("adds methods and fields in place, importing their types", () => {
    expect(ask("add a method moveTo(target: Vec, speed = 1): Promise<void> to Player").text).toBe(
      'import type { Vec } from "./math.js";\n\nexport class Player {\n  async moveTo(target: Vec, speed = 1): Promise<void> {\n    throw new Error("Not implemented.");\n  }\n}\n',
    );
    expect(ask("add a field armor: number to Enemy").text).toContain("  speed = 1; // units\n  armor: number = 0;\n\n  constructor");
    expect(ask("add a method flee to Enemy").text).toContain("Promise<boolean>;\n\n  flee(): void {");
    expect(ask("add a method called reset to Damageable").text).toContain("void;\n  reset(): void;\n}");
  });

  it("puts functions in the named or open file, documented by their purpose", () => {
    expect(ask("create a function distance(a: Vec, b: Vec): number in src/math.ts")).toMatchObject({ path: "src/math.ts", errors: [] });
    expect(ask("create a function called isEven that checks if a number is even").text).toContain("/** Checks if a number is even. */\nexport function isEven(): void {");
  });

  it("asks or refuses instead of guessing", () => {
    expect(ask("write a function that converts celsius to fahrenheit").refused).toMatch(/what to call/);
    expect(ask("add a field name to Player").refused).toMatch(/its type/);
    expect(ask("add a field speed: number to Enemy").refused).toMatch(/already exists/);
    expect(ask("create a function bad(a: ) in src/math.ts").refused).toMatch(/couldn't read/);
    expect(ask("create a class called delete").refused).toMatch(/not a valid name/);
    expect(workspace(TS)("create a function called helper").refused).toMatch(/which file/);
  });
});

describe("several creations in one request", () => {
  const ask = workspace(TS, "src/Player.ts");

  it("adds members to a class created in the same request", () => {
    expect(ask("create a class Inventory in src/items with fields size: number, tags: Map<string, number> and a method add(item: string): boolean")).toEqual({
      path: "src/items/Inventory.ts",
      text: 'export class Inventory {\n  size: number = 0;\n  tags: Map<string, number> = new Map();\n\n  add(item: string): boolean {\n    throw new Error("Not implemented.");\n  }\n}\n',
      errors: [],
    });
    expect(ask("give Player a reload method and a field ammo: number = 3").text).toContain("ammo: number = 3;");
  });

  it("lets a new class implement a new interface, across files", () => {
    const { files, errors } = ask("create an interface Openable with a method open(force: boolean): void and a class Door that implements Openable");
    expect(errors).toEqual([]);
    expect(files?.["src/Openable.ts"]).toBe("export interface Openable {\n  open(force: boolean): void;\n}\n");
    expect(files?.["src/Door.ts"]).toContain('import type { Openable } from "./Openable.js";');
  });

  it("proposes nothing when one step cannot be done", () => {
    expect(ask("create a class Zed and add a field size to it").refused).toMatch(/its type/);
  });

  it("does not split a description", () => {
    expect(prepareRequests("create a function called merge that takes a class and a method")).toHaveLength(1);
    expect(prepareRequests("make a function that loads a file and adds a line")).toHaveLength(1);
  });

  it("writes enums", () => {
    expect(ask("create an enum Color with Red, Green and Blue").text).toBe("export enum Color {\n  Red,\n  Green,\n  Blue,\n}\n");
    expect(ask("create an enum Color").refused).toMatch(/its values/);
  });
});

describe("test outlines", () => {
  it("reads the cases from the code and joins the project's tests", () => {
    const ask = workspace({
      "package.json": '{ "devDependencies": { "jest": "1" } }',
      "src/math.ts": 'export function clamp(v: number, lo = 0): number | undefined {\n  if (lo > v) throw new RangeError("lo is too big");\n  return v;\n}\nfunction hidden() {}\n',
      "test/other.test.ts": "export {};\n",
    });
    expect(ask("write tests for clamp")).toEqual({
      path: "test/math.test.ts",
      text: 'import { clamp } from "../src/math";\n\ndescribe(clamp.name, () => {\n  it.todo("returns the right number");\n  it.todo("works without lo");\n  it.todo("returns undefined when there is no result");\n  it.todo("throws \\"lo is too big\\"");\n});\n',
      errors: [],
    });
    expect(ask("write tests for hidden").refused).toMatch(/not exported/);
    expect(workspace(TS)("write tests for Player").refused).toMatch(/no test framework/);
  });

  it("extends an existing file, importing what it lacks", () => {
    const ask = workspace({
      "a.js": "const half = (x) => x / 2;\nmodule.exports = { half };\n",
      "test/a.test.js": "const { it } = require('node:test');\nit('x', () => {});\n",
    });
    const { path, text, errors } = ask("write tests for half");
    expect({ path, errors }).toEqual({ path: "test/a.test.js", errors: [] });
    expect(text).toMatch(/const \{ describe \} = require\('node:test'\);/);
    expect(text).toContain("const { half } = require('../a');");
    expect(text).toContain("it('x', () => {});\n\ndescribe(half.name, () => {");
  });
});

describe("creating JavaScript", () => {
  const ask = workspace(
    {
      "player.js": "class Player {\n  constructor() {\n    this.hp = 1\n  }\n}\n\nmodule.exports = { Player }\n",
      "enemy.js": "const log = require('./log')\n\nclass Enemy {}\n\nmodule.exports = {\n  Enemy,\n}\n",
      "log.js": "exports.log = (x) => x\n",
    },
    "player.js",
  );

  it("follows CommonJS and the project's style, with types as documentation", () => {
    expect(ask("create a class called Boss that extends Enemy")).toEqual({
      path: "boss.js",
      text: "const { Enemy } = require('./enemy')\n\nclass Boss extends Enemy {}\n\nmodule.exports = { Boss }\n",
      errors: [],
    });
    expect(ask("add a method hit(amount: number): boolean to Player").text).toContain(
      "  }\n\n  /**\n   * @param {number} amount\n   * @returns {boolean}\n   */\n  hit(amount) {\n    throw new Error('Not implemented.')\n  }\n}",
    );
    expect(ask("create a function spawn(x) in enemy.js")).toMatchObject({ errors: [], text: expect.stringContaining("module.exports = {\n  Enemy,\n  spawn,\n}") });
    expect(ask("create a function twice in log.js").text).toMatch(/exports\.twice = twice\n$/);
  });
});

describe("prepareRequest", () => {
  it("leaves other requests exactly as typed", () => {
    for (const text of ["make this function faster", "rename method reload to load", "how do I make a class Foo", "find usages of class Player"]) {
      expect(prepareRequest(text)).toEqual({ text, details: {} });
    }
  });

  it("reads code containing words and punctuation of the sentence", () => {
    expect(prepareRequest("add a field label: Map<string, number> = make('go to it') to Player")).toEqual({
      text: "add a field called label to Player",
      details: { name: "label", type: "Map<string, number>", value: "make('go to it')" },
    });
  });
});
