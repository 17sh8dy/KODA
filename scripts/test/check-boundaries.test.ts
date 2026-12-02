import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkBoundaries, extractImports } from "../check-boundaries.mjs";

const REPO_ROOT = resolve(import.meta.dirname, "..", "..");
const temps: string[] = [];

/** Builds a throwaway repository from a map of relative path → file content. */
function fixture(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "koda-boundaries-"));
  temps.push(root);
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

const corePkg = { "packages/core/package.json": JSON.stringify({ name: "@koda/core" }) };

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("extractImports", () => {
  it("finds static, re-export, side-effect, dynamic and require imports", () => {
    const src = `
      import a from "a";
      import type { B } from "b";
      import { c,
        d } from "c";
      export { e } from "e";
      export * from "f";
      import "g";
      const h = await import("h");
      const i = require("i");
    `;
    expect(extractImports(src).sort()).toEqual(["a", "b", "c", "e", "f", "g", "h", "i"]);
  });
});

describe("checkBoundaries", () => {
  it("passes on the real repository", () => {
    expect(checkBoundaries(REPO_ROOT)).toEqual([]);
  });

  it("passes a clean fixture", () => {
    const root = fixture({ ...corePkg, "packages/core/src/a.ts": `import { b } from "./b.js";` });
    expect(checkBoundaries(root)).toEqual([]);
  });

  it.each([
    ["vscode", `import * as vscode from "vscode";`],
    ["node:fs", `import { readFileSync } from "node:fs";`],
    ["fs", `import fs from "fs";`],
    ["third-party", `import x from "lodash";`],
    ["dynamic vscode", `const v = await import("vscode");`],
  ])("flags core importing %s", (_label, source) => {
    const root = fixture({ ...corePkg, "packages/core/src/a.ts": source });
    expect(checkBoundaries(root)).toHaveLength(1);
  });

  it("flags relative imports escaping a package", () => {
    const root = fixture({
      ...corePkg,
      "packages/extension/src/a.ts": `import { x } from "../../core/src/index.js";`,
    });
    expect(checkBoundaries(root)).toEqual([
      expect.objectContaining({ rule: "relative import escapes its package" }),
    ]);
  });

  it("flags anything importing bench", () => {
    const root = fixture({ "packages/extension/src/a.ts": `import { run } from "@koda/bench";` });
    expect(checkBoundaries(root)).toHaveLength(1);
  });

  it("allows the extension to import vscode, core and Node built-ins", () => {
    const root = fixture({
      "packages/extension/src/a.ts": `import * as vscode from "vscode";\nimport { decide } from "@koda/core";\nimport { join } from "node:path";`,
    });
    expect(checkBoundaries(root)).toEqual([]);
  });

  it("allows the TypeScript adapter only inside the extension worker", () => {
    const ok = fixture({ "packages/extension/src/worker/main.ts": `import { createTsProject } from "@koda/lang-ts";` });
    expect(checkBoundaries(ok)).toEqual([]);
    const bad = fixture({ "packages/extension/src/extension.ts": `import ts from "typescript";` });
    expect(checkBoundaries(bad)).toEqual([expect.objectContaining({ rule: "only allowed under packages/extension/src/worker" })]);
  });

  it("flags core importing the TypeScript adapter", () => {
    const root = fixture({ ...corePkg, "packages/core/src/a.ts": `import { x } from "@koda/lang-ts";` });
    expect(checkBoundaries(root)).toHaveLength(1);
  });

  it("flags runtime dependencies declared by core", () => {
    const root = fixture({
      "packages/core/package.json": JSON.stringify({ name: "@koda/core", dependencies: { leftpad: "1.0.0" } }),
    });
    expect(checkBoundaries(root)).toEqual([expect.objectContaining({ rule: "no runtime dependencies" })]);
  });
});
