import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyChangeset, createCatalogRegistry, createInterpreter, prepareRequests, proposeChange, readFix } from "@koda/core";
import { afterAll, describe, expect, it } from "vitest";
import { createTsProject } from "../src/index.js";

const dirs: string[] = [];
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const registry = createCatalogRegistry();

function workspace(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "koda-fix-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  const project = createTsProject(dir);
  /** `at` is the text under the cursor. */
  return (request: string, file?: string, at?: string) => {
    const before = file && at ? files[file]!.slice(0, files[file]!.indexOf(at)).split("\n") : [""];
    const cursor = { line: before.length, column: before.at(-1)!.length + 1 };
    const [prepared] = prepareRequests(request);
    const read = createInterpreter({ vocabulary: project.vocabulary() }).interpret(prepared!.text);
    const p = proposeChange(read, project, (o) => registry.get(o)?.effect === "write", {
      ...(prepared!.fix ? { fix: prepared!.fix } : {}),
      ...(file ? { currentFile: file, cursor } : {}),
    });
    if (!p) return { refused: "no proposal" };
    if (!p.ok) return { refused: p.title, reason: p.reason, options: p.options?.map((o) => o.request) };
    const applied = applyChangeset(p.changeset, new Map(Object.entries(files)));
    if (!applied.ok) throw new Error(applied.error.message);
    return { title: p.title, steps: p.steps, warnings: p.warnings, errors: p.verification?.introduced.length, texts: Object.fromEntries(applied.changes.map((c) => [c.path, c.after!])) };
  };
}

const LIB = `export class Enemy {
  health = 1;
}
export async function load(): Promise<number> {
  return 1;
}
export interface Shape {
  area(): number;
}
`;

describe("fixing one error", () => {
  const A = `import { Enemy, load } from "./lib";
const e = new Enemy();
e.helth;
async function go() {
  const n: number = load();
  return n;
}
function sync() {
  await load();
}
class Square implements Shape {}
class P { x: number }
const text: string = 5;
`;
  const ask = workspace({ "src/lib.ts": LIB, "src/a.ts": A, "src/ok.ts": "export const fine = 1;\n" });
  const fix = (at: string) => ask("fix this error", "src/a.ts", at);

  it("corrects spelling, imports and awaits", () => {
    expect(fix("helth")).toMatchObject({ title: "Change spelling to 'health' — src/a.ts:3", errors: 0, texts: { "src/a.ts": A.replace("helth", "health") } });
    expect(fix("Shape").texts?.["src/a.ts"]).toContain('import { Enemy, load, Shape } from "./lib";');
    expect(fix("n: number")).toMatchObject({ errors: 0, texts: { "src/a.ts": A.replace("= load()", "= await load()") } });
    expect(fix("await")).toMatchObject({ errors: 0, texts: { "src/a.ts": A.replace("function sync", "async function sync") } });
  });

  it("asks when there are several ways, and takes the answer from anywhere", () => {
    const { refused, options } = fix("x: number");
    expect(refused).toBe("Which fix do you want?");
    expect(options).toHaveLength(2);
    expect(ask(options!.find((o) => o.includes("assertion"))!, "src/ok.ts", "fine")).toMatchObject({ errors: 0, texts: { "src/a.ts": A.replace("x: number", "x!: number;") } });
  });

  it("says so when there is no safe fix or no error", () => {
    expect(fix("text")).toMatchObject({ refused: "No safe fix for this one", reason: expect.stringContaining("What usually helps") });
    expect(ask("fix this bug", "src/ok.ts", "fine").reason).toMatch(/reports no problems/);
    expect(fix("return n").reason).toMatch(/no error on line 6/);
    expect(ask("fix this error").reason).toMatch(/No code file is open/);
  });
});

describe("fixing many errors", () => {
  it("chains clear fixes into one change and reports today's line numbers", () => {
    const ask = workspace({ "src/lib.ts": LIB, "src/a.ts": "const e = new Enemy();\r\ne.helth;\r\nexport class Square implements Shape {\r\n}\r\nconst text: string = 5;\r\n", "src/b.ts": "export const other = new Enemy();\n" });
    const file = ask("fix all errors in this file", "src/a.ts", "const");
    expect(file.errors).toBe(0);
    expect(file.steps).toEqual([
      'src/a.ts:1 — Import Enemy from "./lib"',
      "src/a.ts:2 — Change spelling to 'health'",
      'src/a.ts:3 — Import Shape from "./lib"',
      "src/a.ts:3 — Implement interface 'Shape'",
    ]);
    expect(file.warnings!.join("\n")).toMatch(/placeholders[\s\S]*1 problem left that needs you: src\/a\.ts:5/);
    expect(file.texts!["src/a.ts"]).not.toMatch(/[^\r]\n/);
    expect(Object.keys(ask("fix all errors in the project").texts!)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(ask("add the missing imports", "src/a.ts", "const").steps).toHaveLength(2);
  });
});

describe("fixing JavaScript", () => {
  it("requires a name used without an import, when asked about it", () => {
    const a = "const { b } = require('./b');\nconst z = twice(2);\n";
    const ask = workspace({ "a.js": a, "b.js": "function b() {}\nfunction twice(n) { return n * 2; }\nmodule.exports = { b, twice };\n" });
    expect(ask("fix this", "a.js", "twice")).toMatchObject({ errors: 0, texts: { "a.js": a.replace("{ b }", "{ b, twice }") } });
  });
});

describe("reading fix requests", () => {
  it("finds the place", () => {
    expect(readFix("please fix this error")).toEqual({ where: "here" });
    expect(readFix("Fix all errors in this file.")).toEqual({ where: "file" });
    expect(readFix("can you fix every problem in the project?")).toEqual({ where: "project" });
    expect(readFix("fix the missing import")).toEqual({ where: "here", kinds: "imports" });
    expect(readFix("fix the error at src/a.ts:3:4 by: Add 'await'")).toEqual({ where: "at", file: "src/a.ts", line: 3, column: 4, choice: "Add 'await'" });
  });

  it("leaves other requests alone", () => {
    for (const text of ["fix clamp", "fix the errors in Player", "add a method fix to Player", "add an error field to Player", "fix this error and rename it to x"]) expect(readFix(text)).toBeUndefined();
  });
});
