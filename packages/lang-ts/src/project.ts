/**
 * TypeScript and JavaScript implementation of the core ProjectModel (ADR 0010, 0012), built on one
 * LanguageService with versioned files so edits are re-analysed incrementally.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { posix } from "node:path";
import {
  applyChangeset,
  editFile,
  type Changeset,
  type Conventions,
  type DiagnosticInfo,
  type Location,
  type ModifiableProject,
  type ProducerResult,
  type SymbolEntry,
  type SymbolFacts,
  type SymbolKind,
  type TextEdit,
  type Verification,
  type Vocabulary,
} from "@koda/core";
import ts from "typescript";
import { attempt, createGenerator, difference, type GeneratorContext } from "./create.js";
import { createSnippets } from "./snippets.js";
import { combine as combineSettings, readPackages, type ModuleResolver } from "./config.js";
import { createFixer } from "./fix.js";
import { assignedFunction, exportedNames, exportTarget, isRequireCall, linkedIdentifier, prototypeMember, statementOf } from "./commonjs.js";

const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const JS = /\.(js|jsx|mjs|cjs)$/;
/** Files that can mention a symbol but are never analysed. */
const MARKUP = /\.(html?|vue|svelte|astro)$/;
const IGNORED_DIRS = new Set(["node_modules", "bower_components", "dist", "out", "build", ".git", ".vscode-test", ".worktrees", "coverage"]);
/** Larger JavaScript files are bundles or vendored libraries, not code someone edits by name. */
const MAX_JS_BYTES = 1_000_000;

/**
 * Checker errors that are mistakes in any JavaScript, typed or not. The rest are hidden in files
 * that did not opt into type checking, but still take part in before/after verification.
 */
const PLAIN_JS_ERRORS = new Set([1104, 1105, 1107, 1155, 1163, 1308, 2364, 2451, 2528, 2588, 17009]);

const DEFAULT_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  jsx: ts.JsxEmit.Preserve,
};

export interface Declared {
  readonly qualified: string;
  readonly name: string;
  readonly kind: SymbolKind;
  readonly container?: string;
  readonly file: string;
  /** Declaration node (class, method, property, ...). */
  readonly node: ts.Node;
  /** Name node, used as the position for references. */
  readonly nameNode: ts.Node;
  readonly exported: boolean;
}

interface Reference {
  readonly file: string;
  readonly start: number;
}

interface RenamePlace extends Reference {
  readonly end: number;
  readonly prefix: string;
  readonly suffix: string;
}

export interface TsProject extends ModifiableProject {
  readonly root: string;
  /** Absolute paths of the analysed source files. */
  files(): readonly string[];
  /** Re-read a file from disk (or use `text`); adds it if new, removes it if it no longer exists. */
  updateFile(absolutePath: string, text?: string): void;
}

export interface TsProjectOptions {
  /** Analyse exactly these files instead of using tsconfig.json or scanning the folder. */
  readonly files?: readonly string[];
}

const toPosix = (p: string) => p.replace(/\\/g, "/");

const isIgnoredDir = (name: string) => IGNORED_DIRS.has(name) || name.startsWith(".");

/** JavaScript that is minified, bundled, or compiled from a TypeScript file next to it. */
function isGeneratedJs(file: string): boolean {
  if (!JS.test(file)) return false;
  if (/\.min\.[mc]?js$/.test(file)) return true;
  const stem = file.replace(JS, "");
  const sources = file.endsWith(".mjs") ? [".mts"] : file.endsWith(".cjs") ? [".cts"] : [".ts", ".tsx"];
  if (sources.some((extension) => existsSync(stem + extension))) return true;
  return existsSync(file) && statSync(file).size > MAX_JS_BYTES;
}

function scan(dir: string, out: string[], wanted: RegExp = SOURCE): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!isIgnoredDir(entry.name)) scan(path, out, wanted);
    } else if (wanted.test(entry.name) && !entry.name.endsWith(".d.ts") && !isGeneratedJs(path)) {
      out.push(path);
    }
  }
}

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === kind);

function memberName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  return undefined;
}

export function createTsProject(rootDir: string, options: TsProjectOptions = {}): TsProject {
  const root = toPosix(rootDir).replace(/\/$/, "");
  let compilerOptions = DEFAULT_OPTIONS;
  let fileNames: string[];
  // Like the compiler and VS Code: tsconfig.json wins, jsconfig.json is for JavaScript-only projects.
  const configPath = ["tsconfig.json", "jsconfig.json"].map((name) => posix.join(root, name)).find((path) => existsSync(path));
  const parseConfig = (path: string) => ts.parseJsonConfigFileContent(ts.readConfigFile(path, ts.sys.readFile).config ?? {}, ts.sys, root, undefined, path);
  /** Whether the config itself lists the files (otherwise the folder is scanned). */
  let listed = false;
  /** How imports resolve when packages have their own settings. */
  let resolver: ModuleResolver | undefined;
  /** Files every package leaves out, such as tests: their errors are only reported when asked about. */
  let leftOut: (file: string) => boolean = () => false;
  /** Uses the settings of the packages inside the folder, if there are any. */
  const readSettings = (): string[] => {
    const configs: string[] = [];
    scan(root, configs, /^(?:ts|js)config\.json$/);
    // A folder with both has a tsconfig.json for the compiler: the other one is ignored, as above.
    const packages = readPackages([...(configPath ? [configPath] : []), ...configs.filter((f) => !f.endsWith("/jsconfig.json") || !configs.includes(f.replace(/jsconfig\.json$/, "tsconfig.json")))]);
    if (packages.length === 0) return [];
    const combined = combineSettings(packages);
    resolver = combined.resolver;
    const known: string[] = [];
    scan(root, known);
    const outside = new Set(known.filter((f) => !packages.some((p) => p.files.has(f))));
    leftOut = (f) => outside.has(f);
    compilerOptions = { ...combined.options, noEmit: true };
    if (packages.some((p) => p.options.allowJs ?? p.options.checkJs) || !configPath) compilerOptions.allowJs = true;
    if (!packages.every((p) => p.options.checkJs)) delete compilerOptions.checkJs;
    return [...combined.declarations];
  };
  if (options.files) {
    fileNames = options.files.map(toPosix);
  } else if (configPath) {
    const parsed = parseConfig(configPath);
    compilerOptions = { ...parsed.options, noEmit: true };
    fileNames = parsed.fileNames.map(toPosix).filter((f) => !f.endsWith(".d.ts") || f.startsWith(root));
    listed = fileNames.some((f) => f.startsWith(root + "/") && !f.endsWith(".d.ts"));
    // Solution-style configs ("files": [] plus references) list nothing themselves.
    if (!listed) {
      const found: string[] = [];
      scan(root, found);
      fileNames.push(...readSettings());
      if (found.every((f) => JS.test(f))) compilerOptions = { ...compilerOptions, allowJs: true };
      fileNames.push(...found);
    }
  } else {
    compilerOptions = { ...DEFAULT_OPTIONS, allowJs: true };
    fileNames = readSettings();
    scan(root, fileNames);
  }
  const userChecksJs = compilerOptions.checkJs === true;
  const acceptsJs = compilerOptions.allowJs ?? userChecksJs;
  if (acceptsJs) compilerOptions = { ...compilerOptions, allowJs: true, checkJs: true };
  else fileNames = fileNames.filter((f) => !JS.test(f));
  // On by default since TypeScript 6, but `import "./style.css"` is fine unless a project says otherwise.
  compilerOptions = { ...compilerOptions, noUncheckedSideEffectImports: compilerOptions.noUncheckedSideEffectImports ?? false };
  const projectFiles = new Set(fileNames.filter((f) => f.startsWith(root + "/") && !f.endsWith(".d.ts")));
  const versions = new Map<string, number>();
  const overlay = new Map<string, string | null>();
  const read = (f: string): string | undefined => {
    const held = overlay.get(toPosix(f));
    return held === undefined ? ts.sys.readFile(f) : (held ?? undefined);
  };

  const host: ts.LanguageServiceHost = {
    getScriptFileNames: () => [...fileNames],
    getScriptVersion: (f) => String(versions.get(toPosix(f)) ?? 0),
    getScriptSnapshot: (f) => {
      const text = read(f);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => root,
    getCompilationSettings: () => compilerOptions,
    getDefaultLibFileName: (o) => ts.getDefaultLibFilePath(o),
    fileExists: (f) => (overlay.has(toPosix(f)) ? overlay.get(toPosix(f)) !== null : ts.sys.fileExists(f)),
    readFile: read,
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  };
  if (resolver) {
    const { resolve } = resolver;
    host.resolveModuleNameLiterals = (literals, file, redirected, settings, source) =>
      resolve(literals, file, redirected, settings, source, { fileExists: (f) => host.fileExists(f), readFile: read, directoryExists: ts.sys.directoryExists, getDirectories: ts.sys.getDirectories, ...(ts.sys.realpath ? { realpath: ts.sys.realpath } : {}) });
  }
  const service = ts.createLanguageService(host, ts.createDocumentRegistry());

  // ---- symbol index (rebuilt lazily after edits) ----
  let index: { byName: Map<string, Declared>; byNode: Map<ts.Node, Declared>; bodies: Map<ts.Node, Declared>; list: Declared[]; clashes: Map<string, Set<string>> } | undefined;
  const program = () => service.getProgram()!;
  const relative = (file: string) => posix.relative(root, toPosix(file));

  function buildIndex() {
    const byName = new Map<string, Declared>();
    const byNode = new Map<ts.Node, Declared>();
    /** Function bodies of symbols declared by assignment: what encloses the code inside them. */
    const bodies = new Map<ts.Node, Declared>();
    const list: Declared[] = [];
    const clashes = new Map<string, Set<string>>();
    const add = (d: Declared) => {
      const first = byName.get(d.qualified);
      if (first) {
        // Overloads and merged declarations share a file; the same name in another file is a different symbol.
        if (first.file !== d.file) clashes.set(d.qualified, (clashes.get(d.qualified) ?? new Set([first.file])).add(d.file));
        return;
      }
      byName.set(d.qualified, d);
      byNode.set(d.node, d);
      list.push(d);
      const body = assignedFunction(d.node);
      if (body) bodies.set(body, d);
    };
    const addClass = (node: ts.ClassLikeDeclaration, nameNode: ts.Identifier, file: string, exported: boolean) => {
      const name = nameNode.text;
      add({ qualified: name, name, kind: "class", file, node, nameNode, exported });
      for (const member of node.members) {
        if (!member.name) continue;
        const m = memberName(member.name);
        if (!m) continue;
        const kind: SymbolKind | undefined = ts.isMethodDeclaration(member)
          ? "method"
          : ts.isPropertyDeclaration(member) || ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)
            ? "field"
            : undefined;
        if (kind) add({ qualified: `${name}.${m}`, name: m, kind, container: name, file, node: member, nameNode: member.name, exported });
      }
      addAssignedFields(nameNode, file, exported);
    };
    /** JavaScript fields that exist only as `this.name = value`, normally in the constructor. */
    const addAssignedFields = (owner: ts.Identifier, file: string, exported: boolean) => {
      if (!JS.test(file)) return;
      const name = owner.text;
      program().getTypeChecker().getSymbolAtLocation(owner)?.members?.forEach((member) => {
        const assigned = (member.declarations ?? []).filter(
          (n): n is ts.BinaryExpression & { left: ts.PropertyAccessExpression } =>
            ts.isBinaryExpression(n) && ts.isPropertyAccessExpression(n.left) && n.left.expression.kind === ts.SyntaxKind.ThisKeyword,
        );
        const first = assigned.find((n) => ts.findAncestor(n, ts.isFunctionLike)?.kind === ts.SyntaxKind.Constructor) ?? assigned[0];
        if (!first || byName.get(`${name}.${member.name}`)?.file === file) return;
        const field: Declared = {
          qualified: `${name}.${first.left.name.text}`, name: first.left.name.text, kind: "field", container: name, file, node: first, nameNode: first.left.name, exported,
        };
        add(field);
        for (const n of assigned) byNode.set(n, field);
      });
    };
    const files = [...projectFiles].sort();
    for (const fileName of files) {
      const sf = program().getSourceFile(fileName);
      if (!sf) continue;
      const file = relative(fileName);
      const exportedLater = exportedNames(sf);
      for (const statement of sf.statements) {
        const isExported = (name: string) => hasModifier(statement, ts.SyntaxKind.ExportKeyword) || exportedLater.has(name);
        if (ts.isClassDeclaration(statement) && statement.name) {
          addClass(statement, statement.name, file, isExported(statement.name.text));
        } else if (ts.isInterfaceDeclaration(statement)) {
          const name = statement.name.text;
          const exported = isExported(name);
          add({ qualified: name, name, kind: "interface", file, node: statement, nameNode: statement.name, exported });
          for (const member of statement.members) {
            if (!member.name) continue;
            const m = memberName(member.name);
            if (!m) continue;
            const kind: SymbolKind | undefined = ts.isMethodSignature(member) ? "method" : ts.isPropertySignature(member) ? "field" : undefined;
            if (kind) add({ qualified: `${name}.${m}`, name: m, kind, container: name, file, node: member, nameNode: member.name, exported });
          }
        } else if (ts.isFunctionDeclaration(statement) && statement.name) {
          const name = statement.name.text;
          const exported = isExported(name);
          add({ qualified: name, name, kind: "function", file, node: statement, nameNode: statement.name, exported });
          addAssignedFields(statement.name, file, exported);
        } else if ((ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement)) && statement.name) {
          const name = statement.name.text;
          const exported = isExported(name);
          add({ qualified: name, name, kind: "type", file, node: statement, nameNode: statement.name, exported });
        } else if (ts.isVariableStatement(statement)) {
          for (const decl of statement.declarationList.declarations) {
            if (!ts.isIdentifier(decl.name)) continue;
            const init = decl.initializer;
            // `const x = require("./x")` is an import, not a declaration of this project.
            if (init && JS.test(file) && isRequireCall(init)) continue;
            const kind: SymbolKind = init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) ? "function" : "variable";
            add({ qualified: decl.name.text, name: decl.name.text, kind, file, node: decl, nameNode: decl.name, exported: isExported(decl.name.text) });
          }
        } else if (JS.test(file) && ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression)) {
          const { left, right } = statement.expression;
          const target = exportTarget(left);
          const member = prototypeMember(left);
          if (target && ts.isClassExpression(right) && right.name) addClass(right, right.name, file, true);
          else if (target === "module" && ts.isFunctionExpression(right) && right.name) {
            add({ qualified: right.name.text, name: right.name.text, kind: "function", file, node: right, nameNode: right.name, exported: true });
          } else if (target && target !== "module" && !ts.isIdentifier(right) && !isRequireCall(right) && byName.get(target.text)?.file !== file) {
            const kind: SymbolKind = assignedFunction(left) ? "function" : "variable";
            add({ qualified: target.text, name: target.text, kind, file, node: left, nameNode: target, exported: true });
          } else if (member && byName.get(member.owner)?.file === file) {
            const kind: SymbolKind = assignedFunction(left) ? "method" : "field";
            add({ qualified: `${member.owner}.${member.name.text}`, name: member.name.text, kind, container: member.owner, file, node: left, nameNode: member.name, exported: isExported(member.owner) });
          }
        }
      }
    }
    return { byName, byNode, bodies, list, clashes };
  }
  const idx = () => (index ??= buildIndex());

  function location(sf: ts.SourceFile, pos: number): Location {
    const { line, character } = sf.getLineAndCharacterOfPosition(pos);
    const lineText = sf.text.split(/\r?\n/)[line] ?? "";
    return { file: relative(sf.fileName), line: line + 1, column: character + 1, preview: lineText.trim() };
  }
  const sortLocations = (xs: Location[]) =>
    xs.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line || a.column - b.column));

  /** The declared symbol whose declaration contains `node` (innermost: member before class). */
  function enclosing(node: ts.Node): Declared | undefined {
    for (let n: ts.Node | undefined = node; n; n = n.parent) {
      // `this.x = value` declares a field but does not own the code around it.
      const d = idx().bodies.get(n) ?? (ts.isBinaryExpression(n) ? undefined : idx().byNode.get(n));
      if (d) return d;
    }
    return undefined;
  }

  /** Resolves an identifier to the declared project symbol it refers to (following imports and CommonJS exports). */
  function resolve(identifier: ts.Node): Declared | undefined {
    const checker = program().getTypeChecker();
    let symbol = checker.getSymbolAtLocation(identifier);
    for (let hops = 0; symbol && hops < 10; hops++) {
      if (symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
      let next: ts.Symbol | undefined;
      for (const decl of symbol.declarations ?? []) {
        const d = idx().byNode.get(decl);
        if (d) return d;
        const link = linkedIdentifier(decl);
        if (link) next ??= ts.isShorthandPropertyAssignment(decl) ? checker.getShorthandAssignmentValueSymbol(decl) : checker.getSymbolAtLocation(link);
      }
      symbol = next;
    }
    return undefined;
  }

  const hasJs = () => [...projectFiles].some((f) => JS.test(f));

  /** Every place in the project where `name` is written as an identifier or as `x["name"]`. */
  function mentions(name: string): ts.Node[] {
    const out: ts.Node[] = [];
    for (const file of [...projectFiles].sort()) {
      const sf = program().getSourceFile(file);
      if (!sf?.text.includes(name)) continue;
      const visit = (n: ts.Node): void => {
        if ((ts.isIdentifier(n) || ts.isPrivateIdentifier(n)) && n.text === name) out.push(n);
        else if (ts.isStringLiteralLike(n) && n.text === name && ts.isElementAccessExpression(n.parent)) out.push(n);
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    return out;
  }

  /**
   * Positions to search from. The compiler's own search stops at CommonJS exports, so in projects
   * with JavaScript every mention that resolves to the symbol is a starting point too (ADR 0012).
   * Each is also a use in its own right: the compiler can omit the very place it was asked about.
   */
  function seeds(d: Declared): ts.Node[] {
    if (!hasJs()) return [d.nameNode];
    return [d.nameNode, ...mentions(d.name).filter((n) => n !== d.nameNode && ts.isIdentifier(n) && resolve(n) === d)];
  }

  const placeKey = (file: string, start: number) => `${file}\0${start}`;

  /** All uses of a symbol, without its declaration. May include files outside the project. */
  function uses(d: Declared): Reference[] {
    const out = new Map<string, Reference>();
    const searched = new Set<string>();
    const own = placeKey(toPosix(d.nameNode.getSourceFile().fileName), d.nameNode.getStart());
    for (const seed of seeds(d)) {
      const from = seed.getSourceFile().fileName;
      const seedKey = placeKey(toPosix(from), seed.getStart());
      if (seed !== d.nameNode) out.set(seedKey, { file: toPosix(from), start: seed.getStart() });
      if (searched.has(seedKey)) continue;
      for (const group of service.findReferences(from, seed.getStart()) ?? []) {
        for (const ref of group.references) {
          const file = toPosix(ref.fileName);
          const key = placeKey(file, ref.textSpan.start);
          searched.add(key);
          if (key === own) continue;
          if (ref.isDefinition) {
            // In JavaScript `this.x = 1` and `exports.x = y` count as definitions; they are uses here.
            const sf = program().getSourceFile(file);
            const token = sf && findToken(sf, ref.textSpan.start);
            if (!token || !ts.isPropertyAccessExpression(token.parent)) continue;
          }
          out.set(key, { file, start: ref.textSpan.start });
        }
      }
    }
    return [...out.values()];
  }

  /**
   * Places that use the symbol's name on a value the compiler knows too little about (`any`, or a
   * property it cannot find, like `window.name`), so nobody can tell whether they mean this symbol. Reported for members and for anything declared in JavaScript.
   */
  function uncertain(d: Declared): Location[] {
    if (!d.container && !JS.test(d.file)) return [];
    const checker = program().getTypeChecker();
    const isAny = (n: ts.Node) => (checker.getTypeAtLocation(n).flags & ts.TypeFlags.Any) !== 0;
    const out: Location[] = [];
    for (const n of mentions(d.name)) {
      const parent = n.parent;
      const unknown =
        (ts.isPropertyAccessExpression(parent) && parent.name === n) || (ts.isElementAccessExpression(parent) && parent.argumentExpression === n)
          ? !checker.getSymbolAtLocation(n) && (JS.test(n.getSourceFile().fileName) || isAny(parent.expression))
          : ts.isBindingElement(parent) && ts.isObjectBindingPattern(parent.parent) && (parent.propertyName ?? parent.name) === n
            ? resolve(n) !== d && isAny(parent.parent)
            : false;
      if (unknown) out.push(location(n.getSourceFile(), n.getStart()));
    }
    return sortLocations(out);
  }

  function references(qualifiedName: string): Location[] {
    const d = idx().byName.get(qualifiedName);
    if (!d) return [];
    return sortLocations(uses(d).filter((ref) => projectFiles.has(ref.file)).map((ref) => location(program().getSourceFile(ref.file)!, ref.start)));
  }

  function facts(qualifiedName: string): SymbolFacts | undefined {
    const d = idx().byName.get(qualifiedName);
    if (!d) return undefined;
    const checker = program().getTypeChecker();
    const node = d.node;
    const sf = node.getSourceFile();
    const symbol = checker.getSymbolAtLocation(d.nameNode);
    const doc = symbol ? ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim() : "";

    let signature: string | undefined;
    let returnType: string | undefined;
    const parameters: SymbolFacts["parameters"][number][] = [];
    // `const f = () => …` and `exports.f = function () …` are described by the function itself.
    const fn = ts.isFunctionLike(node) ? node : assignedFunction(node);
    if (fn) {
      const sig = checker.getSignatureFromDeclaration(fn as ts.SignatureDeclaration);
      if (sig) {
        signature = checker.signatureToString(sig, node, ts.TypeFormatFlags.NoTruncation);
        returnType = checker.typeToString(sig.getReturnType(), node, ts.TypeFormatFlags.NoTruncation);
        for (const p of fn.parameters) {
          parameters.push({
            name: p.name.getText(sf),
            type: checker.typeToString(checker.getTypeAtLocation(p), p, ts.TypeFormatFlags.NoTruncation),
            optional: p.questionToken !== undefined || p.initializer !== undefined,
          });
        }
      }
    } else if (d.kind === "field" || d.kind === "variable" || d.kind === "type") {
      signature = checker.typeToString(checker.getTypeAtLocation(d.nameNode), node, ts.TypeFormatFlags.NoTruncation);
    }

    const members = idx().list.filter((m) => m.container === d.qualified).map((m) => m.name);
    const heritage = (token: ts.SyntaxKind) =>
      ts.isClassLike(node) || ts.isInterfaceDeclaration(node)
        ? (node.heritageClauses ?? []).filter((h) => h.token === token).flatMap((h) => h.types.map((t) => t.expression.getText(sf)))
        : [];

    // calls and writes inside the body
    const calls = new Set<string>();
    const writes = new Set<string>();
    const isAssignment = (k: ts.SyntaxKind) => k >= ts.SyntaxKind.FirstAssignment && k <= ts.SyntaxKind.LastAssignment;
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
        const callee = n.expression;
        const target = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
        const resolved = resolve(target);
        if (resolved && resolved.qualified !== d.qualified) calls.add(resolved.qualified);
      }
      const written =
        ts.isBinaryExpression(n) && isAssignment(n.operatorToken.kind)
          ? n.left
          : (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) &&
              (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)
            ? n.operand
            : undefined;
      if (written && ts.isPropertyAccessExpression(written)) {
        const resolved = resolve(written.name);
        if (resolved && (resolved.kind === "field" || resolved.kind === "variable")) writes.add(resolved.qualified);
      }
      ts.forEachChild(n, visit);
    };
    if (fn && "body" in fn && fn.body) visit(fn.body as ts.Node);

    // callers: references that are call/new targets, attributed to their enclosing symbol
    const callers = new Set<string>();
    for (const ref of uses(d)) {
      const refSf = projectFiles.has(ref.file) ? program().getSourceFile(ref.file) : undefined;
      const token = refSf && findToken(refSf, ref.start);
      if (!token) continue;
      const access = ts.isPropertyAccessExpression(token.parent) && token.parent.name === token ? token.parent : token;
      const parent = access.parent;
      if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression === access) {
        callers.add(enclosing(parent)?.qualified ?? relative(ref.file));
      }
    }

    return {
      qualifiedName: d.qualified,
      kind: d.kind,
      location: location(sf, d.nameNode.getStart()),
      exported: d.exported,
      ...(signature !== undefined ? { signature } : {}),
      parameters,
      ...(returnType !== undefined ? { returnType } : {}),
      isAsync: hasModifier(fn ?? node, ts.SyntaxKind.AsyncKeyword),
      ...(doc ? { doc } : {}),
      members,
      extends: heritage(ts.SyntaxKind.ExtendsKeyword),
      implements: heritage(ts.SyntaxKind.ImplementsKeyword),
      calls: [...calls].sort(),
      callers: [...callers].sort(),
      writes: [...writes].sort(),
    };
  }

  function findToken(sf: ts.SourceFile, pos: number): ts.Node | undefined {
    let found: ts.Node | undefined;
    const visit = (n: ts.Node) => {
      if (pos < n.getStart(sf) || pos >= n.getEnd()) return;
      found = n;
      ts.forEachChild(n, visit);
    };
    visit(sf);
    return found;
  }

  /** Files whose type errors the user sees: TypeScript, and JavaScript that opted in. */
  const isTypeChecked = (sf: ts.SourceFile) => !JS.test(sf.fileName) || userChecksJs || /^\s*\/\/\s*@ts-check\b/m.test(sf.text.slice(0, 2000));

  /** `everything` includes type errors in JavaScript that did not opt in (for verification). */
  function diagnostics(file?: string, everything = false): DiagnosticInfo[] {
    const targets = file ? [posix.join(root, toPosix(file))].filter((f) => projectFiles.has(f)) : [...projectFiles].filter((f) => everything || !leftOut(f)).sort();
    const out: DiagnosticInfo[] = [];
    for (const f of targets) {
      const sf = program().getSourceFile(f);
      if (!sf) continue;
      for (const diag of [
        ...service.getSyntacticDiagnostics(f),
        ...service.getSemanticDiagnostics(f).filter((x) => everything || isTypeChecked(sf) || PLAIN_JS_ERRORS.has(x.code)),
      ]) {
        out.push({
          code: diag.code,
          category:
            diag.category === ts.DiagnosticCategory.Error ? "error" : diag.category === ts.DiagnosticCategory.Warning ? "warning" : "suggestion",
          message: ts.flattenDiagnosticMessageText(diag.messageText, "\n"),
          location: location(sf, diag.start ?? 0),
        });
      }
    }
    return out.sort((a, b) =>
      a.location.file < b.location.file ? -1 : a.location.file > b.location.file ? 1 : a.location.line - b.location.line || a.location.column - b.location.column,
    );
  }

  function symbolAt(file: string, line: number, column: number): string | undefined {
    const sf = program().getSourceFile(posix.join(root, toPosix(file)));
    if (!sf || line < 1 || line > sf.getLineStarts().length) return undefined;
    const pos = sf.getPositionOfLineAndCharacter(line - 1, Math.max(0, column - 1));
    const token = findToken(sf, pos);
    if (!token) return undefined;
    if (ts.isIdentifier(token) || ts.isPrivateIdentifier(token)) {
      const referenced = resolve(token);
      if (referenced) return referenced.qualified;
    }
    return enclosing(token)?.qualified;
  }

  function conventions(): Conventions {
    const sources = [...projectFiles].sort().map((f) => program().getSourceFile(f)).filter((s): s is ts.SourceFile => !!s);
    let single = 0;
    let double = 0;
    let withSemi = 0;
    let withoutSemi = 0;
    let tabs = 0;
    let twoMod = 0;
    let fourMod = 0;
    for (const sf of sources) {
      const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, sf.text);
      for (let t = scanner.scan(); t !== ts.SyntaxKind.EndOfFileToken; t = scanner.scan()) {
        if (t === ts.SyntaxKind.StringLiteral) {
          if (scanner.getTokenText().startsWith("'")) single++;
          else double++;
        }
      }
      const visit = (n: ts.Node) => {
        if (
          ts.isExpressionStatement(n) || ts.isVariableStatement(n) || ts.isReturnStatement(n) || ts.isImportDeclaration(n) ||
          ts.isThrowStatement(n) || ts.isPropertyDeclaration(n)
        ) {
          if (n.getText(sf).trimEnd().endsWith(";")) withSemi++;
          else withoutSemi++;
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
      for (const lineText of sf.text.split(/\r?\n/)) {
        const lead = /^[ \t]+/.exec(lineText)?.[0];
        if (!lead || lineText.trim() === "") continue;
        if (lead.includes("\t")) tabs++;
        else if (lead.length % 4 === 0) fourMod++;
        else if (lead.length % 2 === 0) twoMod++;
      }
    }
    const declared = idx().list.filter((d) => !d.container);
    const classes = declared.filter((d) => d.kind === "class");
    const functions = declared.filter((d) => d.kind === "function");
    const allMatch = (xs: Declared[], re: RegExp) => (xs.length === 0 ? "unknown" : xs.every((x) => re.test(x.name)) ? "ok" : "mixed");
    const semicolonTotal = withSemi + withoutSemi;
    const pkg = posix.join(root, "package.json");
    let testFramework: Conventions["testFramework"] = "none";
    if (existsSync(pkg)) {
      const json = JSON.parse(readFileSync(pkg, "utf8")) as Record<string, Record<string, string> | undefined>;
      const deps = { ...(json.dependencies ?? {}), ...(json.devDependencies ?? {}) };
      testFramework = "vitest" in deps ? "vitest" : "jest" in deps ? "jest" : "mocha" in deps ? "mocha" : "none";
    }
    if (testFramework === "none" && sources.some((s) => s.text.includes('"node:test"') || s.text.includes("'node:test'"))) testFramework = "node:test";
    const classNaming = allMatch(classes, /^[A-Z][A-Za-z0-9]*$/);
    const functionNaming = allMatch(functions, /^[a-z][A-Za-z0-9]*$/);
    return {
      files: sources.length,
      quotes: single + double === 0 ? "unknown" : single > double * 3 ? "single" : double > single * 3 ? "double" : "unknown",
      semicolons:
        semicolonTotal === 0 ? "unknown" : withSemi / semicolonTotal >= 0.9 ? "always" : withoutSemi / semicolonTotal >= 0.9 ? "never" : "mixed",
      indentation: tabs + twoMod + fourMod === 0 ? "unknown" : tabs > twoMod + fourMod ? "tabs" : twoMod > 0 ? "2 spaces" : "4 spaces",
      classNames: classNaming === "ok" ? "PascalCase" : classNaming,
      functionNames: functionNaming === "ok" ? "camelCase" : functionNaming,
      testFramework,
    };
  }

  // ---- modifications (ADR 0011): compute changes and check them; never write ----

  /** The declaration to change, or why changing it would be guesswork. */
  function changeable(qualifiedName: string): Declared | string {
    const d = idx().byName.get(qualifiedName);
    if (!d) return `I couldn't find ${qualifiedName} in this project.`;
    const files = idx().clashes.get(qualifiedName) ?? (d.container ? idx().clashes.get(d.container) : undefined);
    if (files) return `Several different declarations are named ${qualifiedName} (${[...files].join(", ")}), so I can't be sure which one you mean.`;
    return d;
  }

  /** Files KODA does not analyse that mention `name`: they would not be updated. */
  function outsideMentions(name: string): string[] {
    const all: string[] = [];
    scan(root, all);
    scan(root, all, MARKUP);
    const word = new RegExp(`(?<![\\w$])${name.replace(/[$]/g, "\\$&")}(?![\\w$])`);
    const missed = all.filter((f) => !projectFiles.has(f) && word.test(ts.sys.readFile(f) ?? "")).map(relative);
    if (missed.length === 0) return [];
    return [`${missed.length} file(s) KODA does not analyse also mention "${name}" and will not be changed: ${missed.slice(0, 5).join(", ")}${missed.length > 5 ? ", …" : ""}`];
  }

  const listPlaces = (places: readonly Location[]) =>
    `${places.slice(0, 5).map((l) => `${l.file}:${l.line}`).join(", ")}${places.length > 5 ? ", …" : ""}`;

  function changesetOf(description: string, edits: Map<string, TextEdit[]>): Changeset {
    const operations = [...edits]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([file, list]) => editFile(relative(file), program().getSourceFile(file)!.text, list.sort((a, b) => a.start - b.start)));
    return { description, operations };
  }

  function renamePlaces(d: Declared): RenamePlace[] {
    const starts = seeds(d);
    const seedKeys = new Set(starts.map((n) => placeKey(toPosix(n.getSourceFile().fileName), n.getStart())));
    const out = new Map<string, RenamePlace>();
    for (const seed of starts) {
      const from = seed.getSourceFile().fileName;
      const seedKey = placeKey(toPosix(from), seed.getStart());
      if (out.has(seedKey)) continue;
      if (seed !== d.nameNode) out.set(seedKey, { file: toPosix(from), start: seed.getStart(), end: seed.getEnd(), prefix: "", suffix: "" });
      for (const at of service.findRenameLocations(from, seed.getStart(), false, false, { providePrefixAndSuffixTextForRename: true }) ?? []) {
        const file = toPosix(at.fileName);
        const key = placeKey(file, at.textSpan.start);
        // `{ name }` keeps its old property name, unless that property is this symbol's own export or
        // import: then both sides are renamed and nothing needs to be spelled out.
        const both = seedKeys.has(key);
        out.set(key, {
          file,
          start: at.textSpan.start,
          end: at.textSpan.start + at.textSpan.length,
          prefix: both ? "" : (at.prefixText ?? ""),
          suffix: both ? "" : (at.suffixText ?? ""),
        });
      }
    }
    return [...out.values()];
  }

  function rename(qualifiedName: string, newName: string): ProducerResult {
    const d = changeable(qualifiedName);
    if (typeof d === "string") return { ok: false, reason: d };
    const no = (reason: string): ProducerResult => ({ ok: false, reason });

    const bare = newName.replace(/^#/, "");
    const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, bare);
    const token = scanner.scan();
    if (!/^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u.test(bare) || (token >= ts.SyntaxKind.FirstReservedWord && token <= ts.SyntaxKind.LastReservedWord)) {
      return no(`"${newName}" is not a valid name.`);
    }
    if (bare === d.name) return no("That is already its name.");
    const wanted = d.container ? `${d.container}.${bare}` : bare;
    if (idx().byName.has(wanted)) return no(`${wanted} already exists.`);

    const source = d.nameNode.getSourceFile();
    const position = d.nameNode.getStart();
    const info = service.getRenameInfo(source.fileName, position, {});
    if (!info.canRename) return no(info.localizedErrorMessage);
    const found = renamePlaces(d);
    if (found.length === 0) return no("The compiler found nothing to rename.");

    const edits = new Map<string, TextEdit[]>();
    for (const at of found) {
      const file = at.file;
      if (!projectFiles.has(file)) return no(`It is also used in ${file.startsWith(root + "/") ? relative(file) : file}, which KODA does not edit.`);
      const list = edits.get(file) ?? [];
      list.push({ start: at.start, end: at.end, newText: `${at.prefix}${bare}${at.suffix}` });
      edits.set(file, list);
    }
    const changeset = changesetOf(`Rename ${qualifiedName} to ${bare}`, edits);

    // A name can capture or be captured by another one and still compile: the renamed symbol must
    // have exactly the same places as before.
    const after = withChangeset(changeset, () => {
      const renamed = idx().byName.get(wanted);
      return renamed && renamePlaces(renamed).length;
    });
    if (after !== found.length) return no(`Renaming to "${bare}" would change what some code refers to (the name is already in use nearby).`);

    const unsure = uncertain(d);
    const warnings =
      unsure.length === 0
        ? []
        : [`${unsure.length} place(s) use "${d.name}" on a value whose type is unknown. They will not be changed; check them yourself: ${listPlaces(unsure)}`];
    return { ok: true, changeset, places: found.length, warnings: [...warnings, ...outsideMentions(d.name)] };
  }

  function remove(qualifiedName: string): ProducerResult {
    const d = changeable(qualifiedName);
    if (typeof d === "string") return { ok: false, reason: d };

    const symbol = program().getTypeChecker().getSymbolAtLocation(d.nameNode);
    const isAssignment = (n: ts.Node) => ts.isBinaryExpression(n) || ts.isPropertyAccessExpression(n);
    // Later assignments (`this.x = 2`) are uses, not declarations to remove.
    const declarations = (symbol?.declarations ?? [d.node]).filter((n) => !isAssignment(n) || n === d.node);
    if (declarations.some((n) => !projectFiles.has(toPosix(n.getSourceFile().fileName)))) {
      return { ok: false, reason: "It is also declared outside the files KODA edits." };
    }
    const targets: ts.Node[] = [];
    for (const node of declarations) {
      if (ts.isVariableDeclaration(node)) {
        const list = node.parent;
        if (!ts.isVariableDeclarationList(list) || list.declarations.length > 1) {
          return { ok: false, reason: "It is declared together with other variables; split the declaration first." };
        }
        targets.push(list.parent);
      } else if (isAssignment(node) || ts.isClassExpression(node) || ts.isFunctionExpression(node)) {
        const statement = isAssignment(node) ? statementOf(node) : undefined;
        if (!statement) return { ok: false, reason: "It is declared inside a larger expression, so it can't be removed on its own." };
        targets.push(statement);
      } else targets.push(node);
    }
    const inside = (file: string, pos: number) => targets.some((n) => toPosix(n.getSourceFile().fileName) === file && pos >= n.getStart() && pos < n.getEnd());

    const blockers = uses(d).flatMap((ref) => {
      const sf = program().getSourceFile(ref.file);
      return sf && !inside(ref.file, ref.start) ? [location(sf, ref.start)] : [];
    });
    if (blockers.length > 0) {
      return { ok: false, reason: `${qualifiedName} is still used in ${blockers.length} place(s). Remove those first.`, blockers: sortLocations(blockers) };
    }

    const unsure = uncertain(d);
    if (unsure.length > 0) {
      return { ok: false, reason: `"${d.name}" is used in ${unsure.length} place(s) on a value whose type is unknown, so ${qualifiedName} may still be needed.`, blockers: unsure };
    }

    const edits = new Map<string, TextEdit[]>();
    for (const target of targets) {
      const sf = target.getSourceFile();
      const file = toPosix(sf.fileName);
      const spans = edits.get(file) ?? [];
      spans.push({ ...removalSpan(sf, target), newText: "" });
      edits.set(file, spans);
    }
    return {
      ok: true,
      changeset: changesetOf(`Delete ${qualifiedName}`, edits),
      places: declarations.length,
      warnings: outsideMentions(d.name),
    };
  }

  /** A declaration with its doc comment and its own lines, leaving no doubled blank line. */
  function removalSpan(sf: ts.SourceFile, node: ts.Node): { start: number; end: number } {
    const text = sf.text;
    let start = node.getStart(sf, true);
    let end = node.getEnd();
    if (text[end] === "," || text[end] === ";") end++;
    const lineStart = text.lastIndexOf("\n", start - 1) + 1;
    const rest = /^[ \t]*(\r?\n|$)/.exec(text.slice(end));
    if (text.slice(lineStart, start).trim() !== "" || !rest) return { start, end };
    start = lineStart;
    end += rest[0].length;
    const blankBefore = start === 0 || /\n[ \t]*\r?\n$/.test(text.slice(0, start));
    const blankAfter = /^[ \t]*\r?\n/.exec(text.slice(end));
    if (blankBefore && blankAfter) end += blankAfter[0].length;
    return { start, end };
  }

  /** Runs `work` with the changeset applied in memory only, then restores the project. */
  function withChangeset<T>(changeset: Changeset, work: () => T): T {
    const before = new Map<string, string>();
    for (const op of changeset.operations) {
      const path = posix.join(root, op.kind === "move" ? op.from : op.path);
      const text = read(path);
      if (text !== undefined) before.set(relative(path), text);
    }
    const applied = applyChangeset(changeset, before);
    if (!applied.ok) throw new Error(applied.error.message);
    const held = new Map(overlay);
    const names = [...fileNames];
    const files = [...projectFiles];
    const bump = () => {
      for (const change of applied.changes) {
        const path = posix.join(root, change.path);
        versions.set(path, (versions.get(path) ?? 0) + 1);
      }
      resolver?.reset();
      index = undefined;
    };
    try {
      for (const change of applied.changes) {
        const path = posix.join(root, change.path);
        overlay.set(path, change.after ?? null);
        if (change.after === undefined) {
          projectFiles.delete(path);
          fileNames = fileNames.filter((f) => f !== path);
        } else if (!projectFiles.has(path)) {
          projectFiles.add(path);
          fileNames.push(path);
        }
      }
      bump();
      return work();
    } finally {
      overlay.clear();
      for (const [path, text] of held) overlay.set(path, text);
      fileNames = names;
      projectFiles.clear();
      for (const path of files) projectFiles.add(path);
      bump();
    }
  }

  /** Missing test-runner types, and "implicitly has an 'any' type" in JavaScript that never asked for type checking. */
  function isUntypedNoise(d: DiagnosticInfo): boolean {
    // "Do you need to install type definitions": `describe` or `node:test` work without them.
    if ([2580, 2582, 2591, 2593].includes(d.code)) return true;
    if (d.code < 7000 || d.code > 7999 || !JS.test(d.location.file)) return false;
    const sf = program().getSourceFile(posix.join(root, d.location.file));
    return !sf || !isTypeChecked(sf);
  }

  /** All current errors, kept until a file changes: every verification compares against them. */
  let errorsNow: DiagnosticInfo[] | undefined;

  function verify(changeset: Changeset, renamed?: { readonly from: string; readonly to: string }): Verification {
    const errors = () => diagnostics(undefined, true).filter((d) => d.category === "error");
    // Matched without line numbers, so edits that only move code do not look like new errors.
    // Old and new name count as the same word: messages quote names, also of places left alone.
    const names = renamed && new RegExp(`(?<![\\w$])(?:${[renamed.from, renamed.to].map((n) => n.replace(/[$]/g, "\\$&")).join("|")})(?![\\w$])`, "g");
    const key = (d: DiagnosticInfo) => `${d.location.file}\0${d.code}\0${names ? d.message.replace(names, "\0") : d.message}`;
    const remaining = new Map<string, number>();
    const before = (errorsNow ??= errors());
    for (const d of before) {
      const k = key(d);
      remaining.set(k, (remaining.get(k) ?? 0) + 1);
    }
    const introduced: DiagnosticInfo[] = [];
    let unchanged = 0;
    for (const d of withChangeset(changeset, errors)) {
      const k = key(d);
      const count = remaining.get(k) ?? 0;
      if (count > 0) {
        remaining.set(k, count - 1);
        unchanged++;
      } else if (!isUntypedNoise(d)) introduced.push(d);
    }
    return { introduced, fixed: before.length - unchanged, unchanged };
  }

  function combine(first: Changeset, second: Changeset, description: string): Changeset {
    const original = new Map<string, string>();
    for (const op of [...first.operations, ...second.operations]) {
      const path = op.kind === "move" ? op.from : op.path;
      const text = read(posix.join(root, path));
      if (text !== undefined) original.set(path, text);
    }
    const middle = applyChangeset(first, original);
    if (!middle.ok) throw new Error(middle.error.message);
    const end = applyChangeset(second, middle.files);
    if (!end.ok) throw new Error(end.error.message);
    const paths = [...new Set([...middle.changes, ...end.changes].map((c) => c.path))];
    return { description, operations: paths.map((path) => difference(path, original.get(path), end.files.get(path)!)) };
  }

  const generating: GeneratorContext = {
    root,
    program,
    service,
    projectFiles,
    relative,
    read,
    conventions,
    changeable,
    declared: () => idx().byName,
    withChangeset,
    allFiles: () => {
      const all: string[] = [];
      scan(root, all);
      return all;
    },
  };
  const { create, recipe, tools } = createGenerator(generating);
  const snippets = createSnippets(generating, tools);

  const fix = createFixer({
    root,
    program,
    service,
    projectFiles,
    relative,
    read,
    conventions,
    declared: () => idx().byName,
    withChangeset,
    leftOut: (file) => leftOut(file),
    shown: (sf, code) => isTypeChecked(sf) || PLAIN_JS_ERRORS.has(code),
    location,
  });

  /** Whether the config includes a file that appeared after start. Read once per batch of updates. */
  let configured: Set<string> | undefined;
  function belongs(file: string): boolean {
    if (!listed || !configPath || !existsSync(file)) return true;
    if (!configured) {
      configured = new Set(parseConfig(configPath).fileNames.map(toPosix));
      queueMicrotask(() => (configured = undefined));
    }
    return configured.has(file);
  }

  return {
    root,
    files: () => [...projectFiles].sort(),
    vocabulary(): Vocabulary {
      const symbols: SymbolEntry[] = idx().list.map((d) => ({
        name: d.name,
        kind: d.kind,
        ...(d.container ? { container: d.container } : { file: d.file }),
      }));
      return { id: posix.basename(root), symbols };
    },
    definition(qualifiedName) {
      const d = idx().byName.get(qualifiedName);
      return d ? location(d.nameNode.getSourceFile(), d.nameNode.getStart()) : undefined;
    },
    references,
    facts,
    diagnostics: (file) => diagnostics(file),
    symbolAt,
    conventions,
    create,
    recipe,
    saveSnippet: (request) => attempt(() => snippets.save(request)),
    addSnippet: (snippet, request) => attempt(() => snippets.add(snippet, request)),
    within: withChangeset,
    combine,
    fix,
    rename,
    remove,
    verify,
    updateFile(absolutePath, text) {
      const file = toPosix(absolutePath);
      if (!file.startsWith(root + "/") || !SOURCE.test(file) || file.endsWith(".d.ts")) return;
      if (relative(file).split("/").slice(0, -1).some(isIgnoredDir)) return;
      if (!projectFiles.has(file) && (!belongs(file) || (JS.test(file) && (!acceptsJs || isGeneratedJs(file))))) return;
      const exists = text !== undefined || (existsSync(file) && statSync(file).isFile());
      if (text !== undefined) overlay.set(file, text);
      else overlay.delete(file);
      if (exists && !projectFiles.has(file)) {
        projectFiles.add(file);
        fileNames.push(file);
      } else if (!exists && projectFiles.has(file)) {
        projectFiles.delete(file);
        fileNames = fileNames.filter((f) => f !== file);
      }
      versions.set(file, (versions.get(file) ?? 0) + 1);
      resolver?.reset();
      index = undefined;
      errorsNow = undefined;
    },
  };
}
