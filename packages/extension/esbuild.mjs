// Bundles the extension (ADR 0006) and the analysis worker (ADR 0010).
// `--tests` also bundles the integration test suite.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { build } from "esbuild";

const common = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "es2022",
  external: ["vscode"],
  logLevel: "warning",
};

// Main bundle: small and fast to load. Never contains the TypeScript compiler.
await build({
  ...common,
  entryPoints: ["src/extension.ts"],
  outfile: "dist/extension.cjs",
  minify: true,
  sourcemap: true,
  // First and last statements of the bundle: module-evaluation timing marks.
  banner: { js: "globalThis.__kodaModuleStart=performance.now();" },
  footer: { js: "globalThis.__kodaModuleEnd=performance.now();" },
});

// Worker bundle: the TypeScript compiler, the project model, the interpreter and the executor.
await build({
  ...common,
  entryPoints: ["src/worker/main.ts"],
  outfile: "dist/worker.cjs",
  minify: true,
  sourcemap: false,
});

// The bundled compiler looks for its lib.*.d.ts files next to the executing script.
const tsLib = dirname(createRequire(import.meta.url).resolve("typescript"));
mkdirSync("dist", { recursive: true });
for (const file of readdirSync(tsLib).filter((f) => /^lib\..*\.d\.ts$/.test(f))) copyFileSync(join(tsLib, file), join("dist", file));

// The bundle contains the compiler, so its notices ship with it.
copyFileSync(join(tsLib, "..", "ThirdPartyNoticeText.txt"), "dist/TypeScript-ThirdPartyNotices.txt");

if (process.argv.includes("--tests")) {
  await build({
    ...common,
    entryPoints: ["test/integration/suite.ts"],
    outfile: "dist-test/suite.cjs",
    sourcemap: "inline",
  });
}
