import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createTsProject } from "../src/index.js";

const dirs: string[] = [];
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function project(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "koda-packages-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return createTsProject(dir);
}

const config = (options: object, include = ["src"]) => JSON.stringify({ compilerOptions: { strict: true, module: "esnext", moduleResolution: "bundler", target: "es2022", ...options }, include });
const JSX = "declare namespace JSX { interface IntrinsicElements { div: object } interface Element {} }\n";

const FILES = {
  "web/tsconfig.json": config({ jsx: "preserve", types: ["gadget"], paths: { "@/*": ["./src/*"] } }),
  "web/src/env.d.ts": JSX,
  "web/node_modules/@types/gadget/index.d.ts": "declare const gadget: number;\n",
  "web/src/App.tsx": 'import "./app.css";\nimport { size } from "@/size";\nimport { area } from "../../core/lib/area";\nexport const App = () => <div />;\nexport const total = area(size, gadget);\n',
  "web/src/size.ts": "export const size = 2;\n",
  "admin/tsconfig.json": config({ paths: { "@/*": ["./src/*"] } }),
  "admin/src/main.ts": 'import { size } from "@/size";\nexport const text: string = size;\n',
  "admin/src/size.ts": 'export const size = "large";\n',
  "core/tsconfig.json": config({ rootDir: "src", outDir: "lib", noUnusedLocals: true }),
  "core/src/area.ts": "export function area(width: number, height: number): number {\n  const unused = 1;\n  return width * height;\n}\n",
  "core/lib/area.d.ts": "export declare function area(width: number, height: number): number;\n",
  "core/test/area.test.ts": "const wrong: string = 5;\n",
};

describe("projects with a config per package", () => {
  it.each([["no", {}], ["an empty", { "tsconfig.json": '{ "files": [], "references": [{ "path": "./core" }] }' }]])("uses each package's settings with %s top-level config", (_, top) => {
    const p = project({ ...FILES, ...top });
    expect(p.diagnostics()).toEqual([]);
    // Through the build output of another package, to its source.
    expect(p.references("area").map((r) => r.file)).toEqual(["web/src/App.tsx", "web/src/App.tsx"]);
    // Tests are left out by the package, but can be asked about.
    expect(p.diagnostics("core/test/area.test.ts").map((d) => d.code)).toEqual([2322]);
  });

  it("still finds real errors, also those a change would cause elsewhere", () => {
    const p = project({ ...FILES, "admin/src/main.ts": 'import { size } from "@/size";\nexport const text: number = size;\n' });
    expect(p.diagnostics().map((d) => `${d.location.file} ${d.code}`)).toEqual(["admin/src/main.ts 2322"]);
    const text = FILES["core/src/area.ts"];
    p.updateFile(join(p.root, "core/src/area.ts"), text.replace("height: number)", "height: string)"));
    expect(p.diagnostics().map((d) => d.location.file)).toContain("web/src/App.tsx");
  });

  it("sees files added later", () => {
    const p = project({ ...FILES, "admin/src/main.ts": 'import { extra } from "@/extra";\nexport const text: string = extra;\n' });
    expect(p.diagnostics().map((d) => d.code)).toEqual([2307]);
    p.updateFile(join(p.root, "admin/src/extra.ts"), 'export const extra = "x";\n');
    expect(p.diagnostics()).toEqual([]);
  });
});
