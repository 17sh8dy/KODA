/**
 * TypeScript implementation of the core ProjectModel (ADR 0010), built on one LanguageService with
 * versioned files so edits are re-analysed incrementally.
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

const SOURCE = /\.(ts|tsx|mts|cts)$/;
const IGNORED_DIRS = new Set(["node_modules", "dist", "out", "build", ".git", ".vscode-test", ".worktrees", "coverage"]);

const DEFAULT_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  noEmit: true,
  skipLibCheck: true,
};

interface Declared {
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

function scan(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name) && !entry.name.startsWith(".")) scan(posix.join(dir, entry.name), out);
    } else if (SOURCE.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      out.push(posix.join(dir, entry.name));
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
  const configPath = posix.join(root, "tsconfig.json");
  if (options.files) {
    fileNames = options.files.map(toPosix);
  } else if (existsSync(configPath)) {
    const config = ts.readConfigFile(configPath, ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(config.config ?? {}, ts.sys, root, undefined, configPath);
    compilerOptions = { ...parsed.options, noEmit: true };
    fileNames = parsed.fileNames.map(toPosix).filter((f) => !f.endsWith(".d.ts") || f.startsWith(root));
    // Solution-style configs ("files": [] plus references) list nothing themselves.
    if (!fileNames.some((f) => f.startsWith(root + "/") && !f.endsWith(".d.ts"))) scan(root, fileNames);
  } else {
    fileNames = [];
    scan(root, fileNames);
  }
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
  const service = ts.createLanguageService(host, ts.createDocumentRegistry());

  // ---- symbol index (rebuilt lazily after edits) ----
  let index: { byName: Map<string, Declared>; byNode: Map<ts.Node, Declared>; list: Declared[]; clashes: Map<string, Set<string>> } | undefined;
  const program = () => service.getProgram()!;
  const relative = (file: string) => posix.relative(root, toPosix(file));

  function buildIndex() {
    const byName = new Map<string, Declared>();
    const byNode = new Map<ts.Node, Declared>();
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
    };
    const files = [...projectFiles].sort();
    for (const fileName of files) {
      const sf = program().getSourceFile(fileName);
      if (!sf) continue;
      const file = relative(fileName);
      for (const statement of sf.statements) {
        const exported = hasModifier(statement, ts.SyntaxKind.ExportKeyword);
        if (ts.isClassDeclaration(statement) && statement.name) {
          const name = statement.name.text;
          add({ qualified: name, name, kind: "class", file, node: statement, nameNode: statement.name, exported });
          for (const member of statement.members) {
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
        } else if (ts.isInterfaceDeclaration(statement)) {
          const name = statement.name.text;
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
          add({ qualified: name, name, kind: "function", file, node: statement, nameNode: statement.name, exported });
        } else if ((ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement)) && statement.name) {
          const name = statement.name.text;
          add({ qualified: name, name, kind: "type", file, node: statement, nameNode: statement.name, exported });
        } else if (ts.isVariableStatement(statement)) {
          for (const decl of statement.declarationList.declarations) {
            if (!ts.isIdentifier(decl.name)) continue;
            const init = decl.initializer;
            const kind: SymbolKind = init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) ? "function" : "variable";
            add({ qualified: decl.name.text, name: decl.name.text, kind, file, node: decl, nameNode: decl.name, exported });
          }
        }
      }
    }
    return { byName, byNode, list, clashes };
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
      const d = idx().byNode.get(n);
      if (d) return d;
    }
    return undefined;
  }

  /** Resolves an identifier to the declared project symbol it refers to (following imports). */
  function resolve(identifier: ts.Node): Declared | undefined {
    const checker = program().getTypeChecker();
    let symbol = checker.getSymbolAtLocation(identifier);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    for (const decl of symbol?.declarations ?? []) {
      const d = idx().byNode.get(decl);
      if (d) return d;
    }
    return undefined;
  }

  function references(qualifiedName: string): Location[] {
    const d = idx().byName.get(qualifiedName);
    if (!d) return [];
    const sf = d.nameNode.getSourceFile();
    const out: Location[] = [];
    const seen = new Set<string>();
    for (const group of service.findReferences(sf.fileName, d.nameNode.getStart()) ?? []) {
      for (const ref of group.references) {
        const file = toPosix(ref.fileName);
        if (ref.isDefinition || !projectFiles.has(file)) continue;
        const refSf = program().getSourceFile(file);
        if (!refSf) continue;
        const loc = location(refSf, ref.textSpan.start);
        const key = `${loc.file}:${loc.line}:${loc.column}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push(loc);
        }
      }
    }
    return sortLocations(out);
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
    if (ts.isFunctionLike(node)) {
      const sig = checker.getSignatureFromDeclaration(node as ts.SignatureDeclaration);
      if (sig) {
        signature = checker.signatureToString(sig, node, ts.TypeFormatFlags.NoTruncation);
        returnType = checker.typeToString(sig.getReturnType(), node, ts.TypeFormatFlags.NoTruncation);
        for (const p of (node as ts.SignatureDeclaration).parameters) {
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
      ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node)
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
    if (ts.isFunctionLike(node) && "body" in node && node.body) visit(node.body as ts.Node);

    // callers: references that are call/new targets, attributed to their enclosing symbol
    const callers = new Set<string>();
    for (const group of service.findReferences(d.nameNode.getSourceFile().fileName, d.nameNode.getStart()) ?? []) {
      for (const ref of group.references) {
        if (ref.isDefinition || !projectFiles.has(toPosix(ref.fileName))) continue;
        const refSf = program().getSourceFile(ref.fileName);
        const token = refSf && findToken(refSf, ref.textSpan.start);
        if (!token) continue;
        const access = ts.isPropertyAccessExpression(token.parent) && token.parent.name === token ? token.parent : token;
        const parent = access.parent;
        if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression === access) {
          const caller = enclosing(parent);
          if (caller) callers.add(caller.qualified);
        }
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
      isAsync: hasModifier(node, ts.SyntaxKind.AsyncKeyword),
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

  function diagnostics(file?: string): DiagnosticInfo[] {
    const targets = file ? [posix.join(root, toPosix(file))].filter((f) => projectFiles.has(f)) : [...projectFiles].sort();
    const out: DiagnosticInfo[] = [];
    for (const f of targets) {
      const sf = program().getSourceFile(f);
      if (!sf) continue;
      for (const diag of [...service.getSyntacticDiagnostics(f), ...service.getSemanticDiagnostics(f)]) {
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
    const word = new RegExp(`(?<![\\w$])${name.replace(/[$]/g, "\\$&")}(?![\\w$])`);
    const missed = all.filter((f) => !projectFiles.has(f) && word.test(ts.sys.readFile(f) ?? "")).map(relative);
    if (missed.length === 0) return [];
    return [`${missed.length} file(s) outside the TypeScript project also mention "${name}" and will not be changed: ${missed.slice(0, 5).join(", ")}${missed.length > 5 ? ", …" : ""}`];
  }

  function changesetOf(description: string, edits: Map<string, TextEdit[]>): Changeset {
    const operations = [...edits]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([file, list]) => editFile(relative(file), program().getSourceFile(file)!.text, list.sort((a, b) => a.start - b.start)));
    return { description, operations };
  }

  function rename(qualifiedName: string, newName: string): ProducerResult {
    const d = changeable(qualifiedName);
    if (typeof d === "string") return { ok: false, reason: d };
    const no = (reason: string): ProducerResult => ({ ok: false, reason });

    const bare = newName.replace(/^#/, "");
    const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, bare);
    const token = scanner.scan();
    if (!/^[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*$/u.test(bare) || (token >= ts.SyntaxKind.FirstReservedWord && token <= ts.SyntaxKind.LastReservedWord)) {
      return no(`"${newName}" is not a valid TypeScript name.`);
    }
    if (bare === d.name) return no("That is already its name.");
    const wanted = d.container ? `${d.container}.${bare}` : bare;
    if (idx().byName.has(wanted)) return no(`${wanted} already exists.`);

    const source = d.nameNode.getSourceFile();
    const position = d.nameNode.getStart();
    const info = service.getRenameInfo(source.fileName, position, {});
    if (!info.canRename) return no(info.localizedErrorMessage);
    const found = service.findRenameLocations(source.fileName, position, false, false, { providePrefixAndSuffixTextForRename: true }) ?? [];
    if (found.length === 0) return no("The compiler found nothing to rename.");

    const edits = new Map<string, TextEdit[]>();
    for (const at of found) {
      const file = toPosix(at.fileName);
      if (!projectFiles.has(file)) return no(`It is also used in ${file.startsWith(root + "/") ? relative(file) : file}, which KODA does not edit.`);
      const list = edits.get(file) ?? [];
      list.push({ start: at.textSpan.start, end: at.textSpan.start + at.textSpan.length, newText: `${at.prefixText ?? ""}${bare}${at.suffixText ?? ""}` });
      edits.set(file, list);
    }
    const changeset = changesetOf(`Rename ${qualifiedName} to ${bare}`, edits);

    // A name can capture or be captured by another one and still compile: the renamed symbol must
    // have exactly the same places as before.
    const after = withChangeset(changeset, () => {
      const renamed = idx().byName.get(wanted);
      if (!renamed) return undefined;
      return service.findRenameLocations(renamed.nameNode.getSourceFile().fileName, renamed.nameNode.getStart(), false, false, {})?.length;
    });
    if (after !== found.length) return no(`Renaming to "${bare}" would change what some code refers to (the name is already in use nearby).`);

    return { ok: true, changeset, places: found.length, warnings: outsideMentions(d.name) };
  }

  function remove(qualifiedName: string): ProducerResult {
    const d = changeable(qualifiedName);
    if (typeof d === "string") return { ok: false, reason: d };

    const symbol = program().getTypeChecker().getSymbolAtLocation(d.nameNode);
    const declarations: readonly ts.Node[] = symbol?.declarations ?? [d.node];
    if (declarations.some((n) => !projectFiles.has(toPosix(n.getSourceFile().fileName)))) {
      return { ok: false, reason: "It is also declared outside the files KODA edits." };
    }
    const inside = (file: string, pos: number) =>
      declarations.some((n) => toPosix(n.getSourceFile().fileName) === file && pos >= n.getStart() && pos < n.getEnd());

    const blockers: Location[] = [];
    for (const group of service.findReferences(d.nameNode.getSourceFile().fileName, d.nameNode.getStart()) ?? []) {
      for (const ref of group.references) {
        const file = toPosix(ref.fileName);
        const sf = program().getSourceFile(file);
        if (ref.isDefinition || !sf || inside(file, ref.textSpan.start)) continue;
        blockers.push(location(sf, ref.textSpan.start));
      }
    }
    if (blockers.length > 0) {
      return { ok: false, reason: `${qualifiedName} is still used in ${blockers.length} place(s). Remove those first.`, blockers: sortLocations(blockers) };
    }

    const edits = new Map<string, TextEdit[]>();
    for (const node of declarations) {
      const sf = node.getSourceFile();
      let target: ts.Node = node;
      if (ts.isVariableDeclaration(node)) {
        const list = node.parent;
        if (!ts.isVariableDeclarationList(list) || list.declarations.length > 1) {
          return { ok: false, reason: "It is declared together with other variables; split the declaration first." };
        }
        target = list.parent;
      }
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

  function verify(changeset: Changeset, renamed?: { readonly from: string; readonly to: string }): Verification {
    const errors = () => diagnostics().filter((d) => d.category === "error");
    // Matched without line numbers, so edits that only move code do not look like new errors.
    const key = (d: DiagnosticInfo, message: string) => `${d.location.file}\0${d.code}\0${message}`;
    const remaining = new Map<string, number>();
    const before = errors();
    for (const d of before) {
      const k = key(d, renamed ? d.message.split(`'${renamed.from}'`).join(`'${renamed.to}'`) : d.message);
      remaining.set(k, (remaining.get(k) ?? 0) + 1);
    }
    const introduced: DiagnosticInfo[] = [];
    let unchanged = 0;
    for (const d of withChangeset(changeset, errors)) {
      const k = key(d, d.message);
      const count = remaining.get(k) ?? 0;
      if (count > 0) {
        remaining.set(k, count - 1);
        unchanged++;
      } else introduced.push(d);
    }
    return { introduced, fixed: before.length - unchanged, unchanged };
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
    diagnostics,
    symbolAt,
    conventions,
    rename,
    remove,
    verify,
    updateFile(absolutePath, text) {
      const file = toPosix(absolutePath);
      if (!file.startsWith(root + "/") || !SOURCE.test(file) || file.endsWith(".d.ts")) return;
      if (file.split("/").some((part) => IGNORED_DIRS.has(part))) return;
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
      index = undefined;
    },
  };
}
