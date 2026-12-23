import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseSnippets, readSnippetRequest, writeSnippets, type Snippet } from "@koda/core";
import { afterAll, describe, expect, it } from "vitest";
import { createTsProject } from "../src/index.js";

const dirs: string[] = [];
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function project(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "koda-snippets-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return createTsProject(dir);
}

const TS = JSON.stringify({ compilerOptions: { strict: true, module: "esnext", moduleResolution: "bundler", target: "es2022", types: [] }, include: ["src"] });
const at = (text: string, offset: number) => ({ line: text.slice(0, offset).split("\n").length, column: offset - text.lastIndexOf("\n", offset - 1) });
const select = (text: string, part: string) => ({ start: at(text, text.indexOf(part)), end: at(text, text.indexOf(part) + part.length), text: part });
const save = (p: ReturnType<typeof project>, request: Parameters<typeof p.saveSnippet>[0]) => {
  const saved = p.saveSnippet(request);
  if (!saved.ok) throw new Error(saved.reason);
  return saved;
};
const add = (p: ReturnType<typeof project>, snippet: Snippet, more: object) => {
  const r = p.addSnippet(snippet, { action: "add", name: snippet.name, ...more });
  if (!r.ok) return r.reason;
  expect(p.verify(r.changeset).introduced).toEqual([]);
  const [op] = r.changeset.operations;
  if (op!.kind === "create") return op!.content;
  if (op!.kind !== "edit") throw new Error(op!.kind);
  const text = readFileSync(join(p.root, op!.path), "utf8");
  return [...op!.edits].sort((a, b) => b.start - a.start).reduce((t, e) => t.slice(0, e.start) + e.newText + t.slice(e.end), text);
};

const ENEMY = `import * as path from "pkg";
import { speed } from "./speed";

export class Enemy {
    health = 3;

    clone(): Enemy {
        return new Enemy();
    }

    where(): string {
        return path.join("a", String(speed));
    }
}

export function run(): number {
    let total = 0;
    for (let i = 0; i < 3; i++) {
        total += i;
    }
    return total;
}
`;
const FILES = {
  "tsconfig.json": TS,
  "node_modules/pkg/index.d.ts": "export function join(...parts: string[]): string;\n",
  "src/speed.ts": "export const speed = 4;\n",
  "src/enemy.ts": ENEMY,
};

describe("reading requests about snippets", () => {
  const names = ["enemy", "move to start"];
  it.each([
    ["save this as a snippet called enemy", { action: "save", name: "enemy" }],
    ["Please save this function as a snippet named Big Boss.", { action: "save", name: "Big Boss" }],
    ["save the class Enemy as snippet foe", { action: "save", name: "foe", symbol: "Enemy" }],
    ["save this as a snippet", { action: "save" }],
    ["replace snippet enemy with this", { action: "save", name: "enemy", replace: true }],
    ["add enemy", { action: "add", name: "enemy" }],
    ["add my enemy snippet here", { action: "add", name: "enemy", here: true }],
    ["add enemy called Boss in src/boss.ts", { action: "add", name: "enemy", as: "Boss", path: "src/boss.ts" }],
    ["add enemy to Player", { action: "add", name: "enemy", to: "Player" }],
    ["add move to start", { action: "add", name: "move to start" }],
    ["add snippet ghost to Player", { action: "add", name: "ghost", to: "Player" }],
    ["add snippet ghost", { action: "add", name: "ghost" }],
    ["delete the snippet enemy", { action: "delete", name: "enemy" }],
    ["my snippets", { action: "list" }],
    ["add a method heal to Enemy", undefined],
    ["add ghost", undefined],
    ["delete enemy", undefined],
    ["rename enemy to foe", undefined],
  ])("%s", (text, expected) => expect(readSnippetRequest(text, names)).toEqual(expected));
});

describe("saving and adding snippets", () => {
  it("saves a class with the packages it needs and reports project code it uses", () => {
    const { snippet, needs } = save(project(FILES), { name: "enemy", symbol: "Enemy" });
    expect(snippet).toMatchObject({ kind: "declarations", main: "Enemy", exported: true, indent: "    ", imports: [{ module: "pkg", kind: "namespace", local: "path" }] });
    expect(snippet.code.startsWith("class Enemy {\n    health = 3;")).toBe(true);
    expect(needs).toEqual(["speed"]);
    expect(parseSnippets(writeSnippets([snippet]))).toEqual([snippet]);
  });

  it("adds it under another name, in the style of the file, with its import", () => {
    const { snippet } = save(project(FILES), { name: "enemy", symbol: "Enemy" });
    const text = "import { speed } from './speed'\n\nexport function half(): number {\n  const by = 2\n  return speed / by\n}\n";
    const out = add(project({ ...FILES, "src/enemy.ts": "export {};\n", "src/game.ts": text }), snippet, { as: "Boss", currentFile: "src/game.ts" });
    expect(out).toContain("import * as path from 'pkg'");
    expect(out).toContain("export class Boss {\n  health = 3;\n\n  clone(): Boss {\n    return new Boss();");
    expect(add(project(FILES), snippet, { currentFile: "src/enemy.ts" })).toMatch(/already has something called Enemy.*called Enemy2/);
  });

  it("puts lines at the cursor and methods into the class around it", () => {
    const p = project(FILES);
    const loop = save(p, { name: "loop", file: "src/enemy.ts", selection: select(ENEMY, "    for (let i = 0; i < 3; i++) {\n        total += i;\n    }\n") });
    expect(loop.snippet).toMatchObject({ kind: "statements", code: "for (let i = 0; i < 3; i++) {\n    total += i;\n}" });
    expect(loop.needs).toEqual(["total"]);
    const text = "export function sum(): number {\n  let total = 1;\n  return total;\n}\n";
    const other = project({ ...FILES, "src/sum.ts": text });
    expect(add(other, loop.snippet, { currentFile: "src/sum.ts", cursor: { line: 2, column: 5 } })).toBe("export function sum(): number {\n  let total = 1;\n  for (let i = 0; i < 3; i++) {\n    total += i;\n  }\n  return total;\n}\n");

    const twice = project({ ...FILES, "src/b.ts": "export class B {\n  clone(): B {\n    return this;\n  }\n}\n" });
    expect(twice.saveSnippet({ name: "copy", symbol: "clone" })).toMatchObject({ ok: false, reason: expect.stringContaining("Enemy.clone") });
    const method = save(p, { name: "copy", symbol: "clone" });
    expect(method.snippet).toMatchObject({ kind: "members", main: "clone" });
    const heal = save(project({ ...FILES, "src/a.ts": "export class A {\n  heal(by: number): number {\n    return by;\n  }\n}\n" }), { name: "heal", symbol: "A.heal" }).snippet;
    expect(add(p, heal, { to: "Enemy", as: "cure" })).toContain("    cure(by: number): number {\n        return by;\n    }\n");
    expect(add(p, heal, {})).toMatch(/Open the file|belongs in a class/);
  });

  it("refuses incomplete code, and types in JavaScript", () => {
    const p = project(FILES);
    expect(p.saveSnippet({ name: "x", file: "src/enemy.ts", selection: select(ENEMY, "for (let i = 0; i < 3; i++) {") })).toMatchObject({ ok: false, reason: expect.stringContaining("not complete code") });
    expect(save(project({ "a.js": "function show() {\n  window.shown = true;\n}\nwindow.show = show;\n", "b.js": "window.shown = false;\n" }), { name: "show", symbol: "show" }).needs).toEqual([]);
    const { snippet } = save(p, { name: "enemy", symbol: "Enemy" });
    expect(add(p, { ...snippet, exported: false }, { as: "Boss", path: "src/boss.ts" })).toContain("export class Boss {");
    const js = project({ "main.js": "const a = 1;\nmodule.exports = { a };\n" });
    expect(add(js, snippet, { currentFile: "main.js" })).toMatch(/uses types/);
    const plain = save(project({ "a.js": "const fs = require('fs');\nfunction load(file) {\n  return fs.readFileSync(file);\n}\nmodule.exports = { load };\n" }), { name: "load", symbol: "load" }).snippet;
    expect(plain.imports).toEqual([{ module: "fs", kind: "default", local: "fs" }]);
    const read = save(project({ "a.js": "const files = require('fs').promises;\nfunction load(file) {\n  return files.readFile(file);\n}\n" }), { name: "load", symbol: "load" }).snippet;
    expect(read.imports).toEqual([{ module: "fs", kind: "named", name: "promises", local: "files" }]);
    expect(add(js, read, { currentFile: "main.js" })).toContain('const { promises: files } = require("fs");');
    const out = add(js, plain, { currentFile: "main.js" });
    expect(out).toContain('const fs = require("fs");');
    expect(out).toContain("function load(file) {");
    expect(out).toMatch(/module\.exports = \{ a, load \}/);
  });
});
