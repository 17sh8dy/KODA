import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyChangeset, type ProducerResult } from "@koda/core";
import { afterEach, describe, expect, it } from "vitest";
import { createTsProject, type TsProject } from "../src/index.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "koda-js-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

function apply(files: Record<string, string>, result: ProducerResult): Record<string, string> {
  if (!result.ok) throw new Error(result.reason);
  const applied = applyChangeset(result.changeset, new Map(Object.entries(files)));
  if (!applied.ok) throw new Error(applied.error.message);
  return Object.fromEntries(applied.changes.map((c) => [c.path, c.after ?? ""]));
}

const at = (project: TsProject, name: string) => project.references(name).map((r) => `${r.file}:${r.line}`);
const errors = (project: TsProject, result: ProducerResult) => (result.ok ? project.verify(result.changeset).introduced : undefined);

const COMMONJS = {
  "math.js": `exports.clamp = function (v, lo, hi) { return Math.min(hi, Math.max(lo, v)); };
const half = (x) => x / 2;
exports.half = half;
function Timer() { this.ticks = 0; }
Timer.prototype.tick = function () { this.ticks++; };
module.exports.Timer = Timer;
`,
  "player.js": `const { clamp } = require("./math");
class Player {
  constructor(name) {
    this.name = name;
    this.health = 100;
  }
  takeDamage(n) {
    this.health = clamp(this.health - n, 0, 100);
  }
  unused() {}
}
function makePlayer(name) { return new Player(name); }
module.exports = { Player, makePlayer };
`,
  "game.js": `const { makePlayer } = require("./player");
const math = require("./math");
const hero = makePlayer("a");
hero.takeDamage(math.half(4));
console.log(hero.health);
new math.Timer().tick();
`,
};

describe("CommonJS projects without a config", () => {
  it("finds classes, assigned fields, prototype methods and exported functions, but not requires", () => {
    const project = createTsProject(write(COMMONJS));
    const names = project.vocabulary().symbols.map((s) => (s.container ? `${s.container}.${s.name}` : s.name)).sort();
    expect(names).toEqual(
      ["Player", "Player.health", "Player.name", "Player.takeDamage", "Player.unused", "Timer", "Timer.tick", "Timer.ticks", "clamp", "half", "hero", "makePlayer"].sort(),
    );
    expect(project.facts("clamp")).toMatchObject({ kind: "function", exported: true, callers: ["Player.takeDamage"] });
    expect(project.facts("makePlayer")).toMatchObject({ callers: ["hero"] });
    expect(project.facts("Timer.tick")).toMatchObject({ callers: ["game.js"] });
    expect(project.facts("Player.takeDamage")).toMatchObject({ calls: ["clamp"], writes: ["Player.health"], exported: true });
  });

  it("follows usages through module.exports and require", () => {
    const project = createTsProject(write(COMMONJS));
    expect(at(project, "makePlayer")).toEqual(["game.js:1", "game.js:3", "player.js:13"]);
    expect(at(project, "clamp")).toEqual(["player.js:1", "player.js:8"]);
    expect(at(project, "half")).toEqual(["game.js:4", "math.js:3", "math.js:3"]);
    expect(at(project, "Player.health")).toEqual(["game.js:5", "player.js:8", "player.js:8"]);
  });

  it("renames on both sides of an export, leaving working code", () => {
    const project = createTsProject(write(COMMONJS));
    const renamed = project.rename("makePlayer", "createPlayer");
    const files = apply(COMMONJS, renamed);
    expect(files["player.js"]).toContain("module.exports = { Player, createPlayer };");
    expect(files["game.js"]).toContain('const { createPlayer } = require("./player");');
    expect(files["game.js"]).toContain('createPlayer("a")');
    expect(errors(project, renamed)).toEqual([]);

    const half = apply(COMMONJS, project.rename("half", "halve"));
    expect(half["math.js"]).toContain("exports.halve = halve;");
    expect(half["game.js"]).toContain("math.halve(4)");

    const field = apply(COMMONJS, project.rename("Player.health", "hp"));
    expect(field["player.js"]).toContain("this.hp = clamp(this.hp - n, 0, 100);");
    expect(field["game.js"]).toContain("hero.hp");
  });

  it("deletes unused members and refuses while an export still names the symbol", () => {
    const project = createTsProject(write(COMMONJS));
    const removed = project.remove("Player.unused");
    expect(apply(COMMONJS, removed)["player.js"]).not.toContain("unused");
    expect(errors(project, removed)).toEqual([]);
    expect(project.remove("makePlayer")).toMatchObject({ ok: false });
  });

  it("does not claim to know what an untyped value is", () => {
    const files = { ...COMMONJS, "hit.js": "module.exports = function hit(target) { target.takeDamage(1); target.unused(); };\n", "index.html": '<a onclick="hero.takeDamage(1)">hit</a>\n' };
    const project = createTsProject(write(files));
    const renamed = project.rename("Player.takeDamage", "hurt");
    expect(renamed.ok && renamed.warnings).toEqual([expect.stringContaining("hit.js:1"), expect.stringContaining("index.html")]);
    expect(project.remove("Player.unused")).toMatchObject({ ok: false, blockers: [{ file: "hit.js", line: 1 }] });
  });
});

describe("verification", () => {
  it("does not blame a rename for old errors that quote the name, and lists window globals", () => {
    const files = { "a.js": "class Api {}\nwindow.Api = Api;\nexport { Api };\n", "b.js": "window.Api.go();\nexport {};\n" };
    const project = createTsProject(write(files));
    const renamed = project.rename("Api", "Client");
    expect(errors(project, renamed)).toEqual([]);
    expect(renamed.ok && renamed.warnings).toEqual([expect.stringContaining("a.js:2, b.js:1")]);
  });
});

describe("ES modules and JSX", () => {
  it("renames across imports and keeps the shape of unrelated objects", () => {
    const files = {
      "score.mjs": "function score(a) { return a; }\nexport { score };\n",
      "App.jsx": 'import { score } from "./score.mjs";\nexport const App = () => <b title={String(score(1))} />;\nexport const api = { score };\n',
    };
    const project = createTsProject(write(files));
    const out = apply(files, project.rename("score", "points"));
    expect(out["score.mjs"]).toBe("function points(a) { return a; }\nexport { points };\n");
    expect(out["App.jsx"]).toContain("import { points }");
    expect(out["App.jsx"]).toContain("{ score: points }");
    expect(project.facts("App")).toMatchObject({ kind: "function", calls: ["score"] });
  });
});

describe("which JavaScript belongs to a project", () => {
  it("skips minified and compiled files, and shows only real mistakes unless checking is on", () => {
    const dir = write({ "a.ts": "export const a = 1;\n", "a.js": "exports.a = 1;\n", "lib.min.js": "var z=1;\n", "b.js": "const k = 1;\nk = nope;\n" });
    const project = createTsProject(dir);
    expect(project.files().map((f) => f.slice(project.root.length + 1))).toEqual(["a.ts", "b.js"]);
    expect(project.diagnostics("b.js").map((d) => d.code)).toEqual([2588]);
    project.updateFile(join(dir, "b.js"), "// @ts-check\nnope();\n");
    expect(project.diagnostics("b.js").map((d) => d.code)).toEqual([2304]);
  });

  it("respects tsconfig.json and jsconfig.json", () => {
    const source = { "src/a.ts": "export const a = 1;\n", "src/b.js": "export const b = 1;\n", "tools/c.js": "export const c = 1;\n" };
    const names = (p: TsProject) => p.vocabulary().symbols.map((s) => s.name);
    const strictDir = write({ ...source, "tsconfig.json": '{ "include": ["src"] }' });
    const strict = createTsProject(strictDir);
    strict.updateFile(join(strictDir, "src", "b.js"));
    expect(names(strict)).toEqual(["a"]);
    const mixedDir = write({ ...source, "tsconfig.json": '{ "compilerOptions": { "allowJs": true }, "include": ["src"] }' });
    const mixed = createTsProject(mixedDir);
    mixed.updateFile(join(mixedDir, "tools", "c.js"));
    expect(names(mixed)).toEqual(["a", "b"]);
    expect(names(createTsProject(write({ ...source, "jsconfig.json": '{ "include": ["tools"] }' })))).toEqual(["c"]);
  });
});
