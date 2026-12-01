// Bundles the extension into one CommonJS file for fast activation (ADR 0006).
// `--tests` also bundles the integration test suite.
import { build } from "esbuild";

const common = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "es2022",
  external: ["vscode"],
  logLevel: "warning",
};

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

if (process.argv.includes("--tests")) {
  await build({
    ...common,
    entryPoints: ["test/integration/suite.ts"],
    outfile: "dist-test/suite.cjs",
    sourcemap: "inline",
  });
}
