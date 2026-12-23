import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyChangeset, createInterpreter, prepareRequests, proposeSequence, readRecipes, type Vocabulary } from "@koda/core";
import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";
import { createTsProject } from "../src/index.js";
import { RECIPE_IDS, recipeFor } from "../src/recipes.js";

const dirs: string[] = [];
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function workspace(files: Record<string, string>, currentFile?: string) {
  const dir = mkdtempSync(join(tmpdir(), "koda-recipe-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  const project = createTsProject(dir);
  return (request: string) => {
    const interpret = (text: string, vocabulary: Vocabulary) => createInterpreter({ vocabulary }).interpret(text);
    const { proposal: p } = proposeSequence(prepareRequests(request), interpret, project, () => true, currentFile ? { currentFile } : {});
    if (!p?.ok) return { refused: p?.reason ?? "no proposal" };
    const applied = applyChangeset(p.changeset, new Map(Object.entries(files)));
    if (!applied.ok) throw new Error(applied.error.message);
    return { path: applied.changes[0]!.path, text: applied.changes[0]!.after!, warnings: p.warnings, errors: p.verification?.introduced.map((d) => d.message) };
  };
}

describe("reading requests for ready-made code", () => {
  it("knows its pieces, their parts and names", () => {
    expect(readRecipes("create a three.js scene with a camera, lights, a cube and orbit controls called createWorld in src/world.ts")).toEqual([
      { id: "scene", name: "createWorld", parts: ["lights", "cube", "controls"], path: "src/world.ts" },
    ]);
    expect(readRecipes("add orbit controls and lights")?.map((r) => r.id)).toEqual(["controls", "lights"]);
    expect(readRecipes("create a scene in three.js")).toEqual([{ id: "scene", parts: [] }]);
    expect(readRecipes("add a cube called hero to the scene")).toEqual([{ id: "cube", name: "hero" }]);
    expect(readRecipes("create a function called clamp")).toEqual([{ id: "clamp", name: "clamp" }]);
  });

  it("leaves everything else alone", () => {
    for (const text of ["create a function clamp(v: number)", "create a class called Scene", "add a method shuffle to Deck", "add a delay", "write a debounce function that logs", "find the scene", "create a class A and a scene"]) {
      expect(readRecipes(text), text).toBeUndefined();
    }
  });
});

describe("ready-made code", () => {
  it("is valid in both languages for every piece", () => {
    for (const id of RECIPE_IDS) {
      const { code } = recipeFor(id, ["lights", "cube", "floor", "controls"])!;
      for (const [name, text] of [["a.ts", code.replace(/[«»]/g, "")], ["a.js", code.replace(/«[^»]*»/g, "")]] as const) {
        const { diagnostics } = ts.transpileModule(text, { fileName: name, reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022, allowJs: true } });
        expect(diagnostics, `${id} in ${name}`).toEqual([]);
      }
    }
  });

  it("type-checks helpers and matches the project's style", () => {
    const ask = workspace({ "src/util.ts": "export const a = 'x'\nexport const b = 'y'\n" }, "src/util.ts");
    for (const request of ["write a debounce function", "add a shuffle helper", "write a retry function", "create an event emitter"]) expect(ask(request).errors, request).toEqual([]);
    expect(ask("write a clamp function").text).toContain("export function clamp(value: number, min: number, max: number): number {\n  return Math.min(Math.max(value, min), max)\n}");
  });

  it("adds to the objects of the open file, under their own names", () => {
    const main = "import * as THREE from 'three';\n\nconst world = new THREE.Scene();\nconst cam = new THREE.PerspectiveCamera(75, 1, 0.1, 100); // eye\nconst view = new THREE.WebGLRenderer();\nview.render(world, cam);\n";
    const ask = workspace({ "main.js": main }, "main.js");
    const { text, warnings } = ask("add orbit controls and a cube called hero");
    expect(text).toContain("import * as THREE from 'three';\nimport { OrbitControls } from 'three/addons/controls/OrbitControls.js';\n");
    expect(text).toContain("const view = new THREE.WebGLRenderer();\nconst controls = new OrbitControls(cam, view.domElement);\n");
    expect(text).toContain("world.add(hero);");
    expect(warnings).toEqual(["This needs Three.js. Run in the terminal: npm install three"]);
    expect(ask("add a cube called cam").refused).toMatch(/already has something called cam/);
  });

  it("writes a scene in its own file and says what it doesn't know", () => {
    const ask = workspace({ "src/main.js": "export const a = 1;\n" }, "src/main.js");
    const { path, text } = ask("create a scene with a sphere");
    expect(path).toBe("src/scene.js");
    expect(text).toMatch(/^import \* as THREE from "three";\n\n\/\*\*/);
    expect(text).toContain("new THREE.DirectionalLight");
    expect(text).not.toContain("OrbitControls");
    expect(ask("create a scene with fog").refused).toMatch(/no ready-made fog/);
  });
});
