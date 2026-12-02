import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRng } from "./noise.js";

/**
 * Writes a seeded synthetic TypeScript project: `files` modules, each with one class (2 fields,
 * 3 methods) that imports and calls classes from up to 3 earlier modules. Deterministic per seed.
 */
export function generateProject(dir: string, files: number, seed: number): { files: number; symbols: number } {
  const rng = createRng(seed);
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { target: "ES2022", module: "ESNext", moduleResolution: "Bundler", strict: true, noEmit: true, skipLibCheck: true }, include: ["src"] }),
  );
  for (let i = 0; i < files; i++) {
    const deps = new Set<number>();
    for (let k = 0; k < 3 && i > 0; k++) deps.add(Math.floor(rng() * i));
    const imports = [...deps].map((d) => `import { Module${d} } from "./module${d}";`).join("\n");
    const calls = [...deps].map((d) => `    total += new Module${d}().compute(value + ${d});`).join("\n");
    const text = `${imports}

/** Synthetic module ${i}. */
export class Module${i} {
  count = ${i};
  label = "module-${i}";

  compute(value: number): number {
    let total = value * this.count;
${calls}
    return total;
  }

  describe(): string {
    return \`\${this.label}: \${this.compute(1)}\`;
  }

  reset(): void {
    this.count = 0;
  }
}
`;
    writeFileSync(join(dir, "src", `module${i}.ts`), text);
  }
  return { files, symbols: files * 6 };
}
