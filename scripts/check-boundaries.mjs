#!/usr/bin/env node
// Enforces package dependency rules (ADR 0003). Regex-based and deliberately conservative:
// an import-like string inside a comment is also flagged.
import { builtinModules } from "node:module";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** @type {import("./check-boundaries.d.mts").PackageRule[]} */
export const DEFAULT_RULES = [
  { dir: "packages/core", allowedPackages: [], allowNodeBuiltins: false, allowRuntimeDependencies: false },
  { dir: "packages/lang-ts", allowedPackages: ["@koda/core", "typescript"], allowNodeBuiltins: true, allowRuntimeDependencies: true },
  {
    dir: "packages/extension",
    allowedPackages: ["vscode", "@koda/core", "@koda/lang-ts", "typescript"],
    allowNodeBuiltins: true,
    allowRuntimeDependencies: true,
    // The TypeScript compiler is only loaded inside the worker bundle (ADR 0010).
    restricted: { packages: ["@koda/lang-ts", "typescript"], onlyUnder: "src/worker" },
  },
  { dir: "bench/runner", allowedPackages: ["@koda/core", "@koda/lang-ts"], allowNodeBuiltins: true, allowRuntimeDependencies: true },
];

const SOURCE_EXTENSIONS = new Set([".ts", ".mts", ".cts", ".js", ".mjs", ".cjs"]);
const BUILTINS = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));
const IMPORT_PATTERNS = [
  /\bimport\s+(?:type\s+)?[^'"]*?\bfrom\s*["']([^"']+)["']/g, // import x from "y"
  /\bexport\s+(?:type\s+)?[^'";]*?\bfrom\s*["']([^"']+)["']/g, // export { x } from "y"
  /\bimport\s*["']([^"']+)["']/g, // import "y"
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g, // import("y")
  /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g, // require("y")
];

/** Returns the import specifiers found in source text. */
export function extractImports(source) {
  const found = new Set();
  for (const pattern of IMPORT_PATTERNS) {
    for (const match of source.matchAll(pattern)) found.add(match[1]);
  }
  return [...found];
}

function packageName(specifier) {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

function listSourceFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listSourceFiles(full));
    else if (SOURCE_EXTENSIONS.has(extname(entry)) && !entry.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

/**
 * Checks every rule's `src/` tree under `root`. Packages whose directory does not exist are skipped.
 * @returns {import("./check-boundaries.d.mts").Violation[]}
 */
export function checkBoundaries(root, rules = DEFAULT_RULES) {
  const violations = [];
  for (const rule of rules) {
    const packageDir = resolve(root, rule.dir);
    if (!existsSync(packageDir)) continue;

    const manifestPath = join(packageDir, "package.json");
    if (!rule.allowRuntimeDependencies && existsSync(manifestPath)) {
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
        const names = Object.keys(manifest[field] ?? {});
        if (names.length > 0) {
          violations.push({ file: relative(root, manifestPath), specifier: names.join(", "), rule: `no runtime ${field}` });
        }
      }
    }

    for (const file of listSourceFiles(join(packageDir, "src"))) {
      const source = readFileSync(file, "utf8");
      for (const specifier of extractImports(source)) {
        const at = relative(root, file);
        if (specifier.startsWith(".")) {
          const target = resolve(dirname(file), specifier);
          if (target !== packageDir && !target.startsWith(packageDir + sep)) {
            violations.push({ file: at, specifier, rule: "relative import escapes its package" });
          }
        } else if (BUILTINS.has(specifier) || specifier.startsWith("node:")) {
          if (!rule.allowNodeBuiltins) violations.push({ file: at, specifier, rule: "Node built-ins are not allowed" });
        } else if (!rule.allowedPackages.includes(packageName(specifier))) {
          violations.push({ file: at, specifier, rule: `package not allowed in ${rule.dir}` });
        } else if (rule.restricted?.packages.includes(packageName(specifier))) {
          const allowedDir = join(packageDir, rule.restricted.onlyUnder);
          if (!file.startsWith(allowedDir + sep)) {
            violations.push({ file: at, specifier, rule: `only allowed under ${rule.dir}/${rule.restricted.onlyUnder}` });
          }
        }
      }
    }
  }
  return violations;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const violations = checkBoundaries(root);
  if (violations.length === 0) {
    console.log("check-boundaries: OK");
  } else {
    for (const v of violations) console.error(`${v.file}: "${v.specifier}" — ${v.rule}`);
    console.error(`check-boundaries: ${violations.length} violation(s)`);
    process.exitCode = 1;
  }
}
