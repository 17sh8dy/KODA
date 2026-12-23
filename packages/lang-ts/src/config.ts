/**
 * Settings of projects split into packages, each with its own tsconfig.json (ADR 0016). They are
 * analysed as one program, so symbols can be followed from package to package: libraries, type
 * packages and declaration files are combined, and imports resolve by the settings of the package
 * they are written in.
 */
import { posix } from "node:path";
import ts from "typescript";

const toPosix = (p: string) => p.replace(/\\/g, "/");
const isInside = (folder: string, file: string) => file.startsWith(`${folder}/`);
const isDeclaration = (file: string) => /\.d\.[cm]?ts$/.test(file);

export interface PackageConfig {
  readonly folder: string;
  readonly options: ts.CompilerOptions;
  readonly files: ReadonlySet<string>;
}

export interface CombinedSettings {
  readonly options: ts.CompilerOptions;
  /** Declaration files the packages rely on: their own, and those of their type packages. */
  readonly declarations: readonly string[];
  readonly resolver: ModuleResolver;
}

export interface ModuleResolver {
  resolve(literals: readonly ts.StringLiteralLike[], containingFile: string, redirected: ts.ResolvedProjectReference | undefined, options: ts.CompilerOptions, source: ts.SourceFile, host: ts.ModuleResolutionHost): readonly ts.ResolvedModuleWithFailedLookupLocations[];
  /** Call when files appear, change or disappear. */
  reset(): void;
}

/** Reads the given configs and every config they refer to. Configs that list no files are left out. */
export function readPackages(configPaths: readonly string[]): PackageConfig[] {
  const queue = configPaths.map(toPosix);
  const seen = new Set<string>();
  const out: PackageConfig[] = [];
  for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
    if (seen.has(path) || !ts.sys.fileExists(path)) continue;
    seen.add(path);
    const folder = posix.dirname(path);
    const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(path, ts.sys.readFile).config ?? {}, ts.sys, folder, undefined, path);
    queue.push(...(parsed.projectReferences ?? []).map((r) => toPosix(ts.resolveProjectReferencePath(r))));
    if (parsed.fileNames.length > 0) out.push({ folder, options: parsed.options, files: new Set(parsed.fileNames.map(toPosix)) });
  }
  // The largest package decides where settings can't be combined.
  return out.sort((a, b) => b.files.size - a.files.size || (a.folder < b.folder ? -1 : 1));
}

/** Settings about how code is written: an error counts only when every package asks for it. */
const STYLE_CHECKS = [
  "allowUnreachableCode", "allowUnusedLabels", "erasableSyntaxOnly", "exactOptionalPropertyTypes", "isolatedDeclarations", "isolatedModules", "noFallthroughCasesInSwitch",
  "noImplicitOverride", "noImplicitReturns", "noPropertyAccessFromIndexSignature", "noUncheckedIndexedAccess", "noUncheckedSideEffectImports", "noUnusedLocals",
  "noUnusedParameters", "verbatimModuleSyntax",
] as const;
/** Settings that allow more code: one package is enough. */
const PERMISSIONS = ["allowArbitraryExtensions", "allowImportingTsExtensions", "allowSyntheticDefaultImports", "allowUmdGlobalAccess", "esModuleInterop", "resolveJsonModule"] as const;
/** Only about output, or about one package on its own. */
const OUTPUT = ["composite", "incremental", "tsBuildInfoFile", "outDir", "outFile", "rootDir", "rootDirs", "declaration", "declarationDir", "declarationMap", "emitDeclarationOnly", "configFilePath", "baseUrl", "paths", "pathsBasePath", "typeRoots", "customConditions"] as const;

export function combine(packages: readonly PackageConfig[]): CombinedSettings {
  const [main] = packages;
  const every = packages.map((p) => p.options);
  const options: ts.CompilerOptions = { ...main!.options };
  for (const name of OUTPUT) delete options[name];
  for (const name of STYLE_CHECKS) {
    const same = every.every((o) => o[name] === every[0]![name]);
    if (!same) delete options[name];
  }
  for (const name of PERMISSIONS) if (every.some((o) => o[name])) options[name] = true;

  options.target = Math.max(...every.map((o) => o.target ?? ts.ScriptTarget.ES2022));
  const libraries = new Set(every.flatMap((o) => o.lib ?? [ts.getDefaultLibFileName(o)]));
  // Browser and worker globals contradict each other.
  if ([...libraries].some((lib) => /\.dom\.|\.full\.|^lib\.d\.ts$/.test(lib))) for (const lib of libraries) if (/webworker/.test(lib)) libraries.delete(lib);
  options.lib = [...libraries];
  options.jsx = every.find((o) => o.jsx !== undefined)?.jsx ?? ts.JsxEmit.Preserve;

  // Short import names ("@/x") that mean one thing in the whole project are also used in new imports.
  const paths = new Map<string, string[] | undefined>();
  for (const p of packages) {
    for (const [name, targets] of Object.entries(p.options.paths ?? {})) {
      const base = toPosix((p.options.baseUrl ?? (p.options.pathsBasePath as string | undefined)) ?? p.folder);
      paths.set(name, paths.has(name) ? undefined : targets.map((target) => posix.resolve(base, target)));
    }
  }
  const unique = [...paths].filter((entry): entry is [string, string[]] => entry[1] !== undefined);
  if (unique.length > 0) {
    options.paths = Object.fromEntries(unique);
    options.pathsBasePath = main!.folder;
  }

  // Type packages are found from each package's folder, so they are added as files.
  options.types = [];
  const declarations = new Map<string, string>();
  for (const p of packages) {
    const from = posix.join(p.folder, "tsconfig.json");
    for (const name of ts.getAutomaticTypeDirectiveNames({ ...p.options, configFilePath: from }, ts.sys)) {
      if (declarations.has(name)) continue;
      const file = ts.resolveTypeReferenceDirective(name, from, { ...p.options, configFilePath: from }, ts.sys).resolvedTypeReferenceDirective?.resolvedFileName;
      if (file) declarations.set(name, toPosix(file));
    }
    for (const file of p.files) if (isDeclaration(file)) declarations.set(file, file);
  }
  return { options, declarations: [...new Set(declarations.values())], resolver: createResolver(packages) };
}

function createResolver(packages: readonly PackageConfig[]): ModuleResolver {
  const byDepth = [...packages].sort((a, b) => b.folder.length - a.folder.length);
  const owners = new Map<string, PackageConfig | undefined>();
  const ownerOf = (file: string) => {
    if (!owners.has(file)) owners.set(file, byDepth.find((p) => p.files.has(file)) ?? byDepth.find((p) => isInside(p.folder, file)));
    return owners.get(file);
  };
  let caches = new Map<PackageConfig, ts.ModuleResolutionCache>();

  /** Another package's build output stands for its source, which is what people want to see and edit. */
  function sourceOf(file: string): string | undefined {
    if (!isDeclaration(file)) return undefined;
    for (const p of byDepth) {
      const output = p.options.declarationDir ?? p.options.outDir;
      if (!output || !isInside(toPosix(output), file)) continue;
      const path = posix.relative(toPosix(output), file).replace(/\.d\.([cm]?)ts$/, ".$1ts");
      for (const folder of [p.options.rootDir && toPosix(p.options.rootDir), p.folder, posix.join(p.folder, "src")]) {
        const source = folder && [posix.join(folder, path), posix.join(folder, `${path}x`)].find((f) => p.files.has(f));
        if (source) return source;
      }
    }
    return undefined;
  }

  return {
    reset: () => void (caches = new Map()),
    resolve(literals, containingFile, redirected, combined, source, host) {
      const owner = ownerOf(toPosix(containingFile));
      const options = owner?.options ?? combined;
      let cache = owner && caches.get(owner);
      if (owner && !cache) caches.set(owner, (cache = ts.createModuleResolutionCache(owner.folder, (f) => f, options)));
      return literals.map((literal) => {
        const found = ts.resolveModuleName(literal.text, containingFile, options, host, cache, redirected, ts.getModeForUsageLocation(source, literal, options));
        const own = found.resolvedModule && sourceOf(toPosix(found.resolvedModule.resolvedFileName));
        return own ? { ...found, resolvedModule: { ...found.resolvedModule!, resolvedFileName: own, extension: posix.extname(own), isExternalLibraryImport: false } } : found;
      });
    },
  };
}
