/** Saves the user's code as a snippet and puts it back into any project (ADR 0017). */
import { existsSync } from "node:fs";
import { posix } from "node:path";
import type { ProducerResult, SaveRequest, SaveResult, Snippet, SnippetImport, SnippetRequest } from "@koda/core";
import ts from "typescript";
import { isRequireCall } from "./commonjs.js";
import { boundNames, posixPath, Refusal, type GeneratorContext, type GeneratorTools } from "./create.js";
import type { Style } from "./style.js";

const JS = /^\.(?:[cm]?js|jsx)$/;
const MAX_LENGTH = 50_000;
type AddRequest = Extract<SnippetRequest, { action: "add" }> & { readonly currentFile?: string; readonly cursor?: { readonly line: number; readonly column: number } };

const parse = (code: string, extension: string) => ts.createSourceFile(`snippet${extension}`, code, ts.ScriptTarget.Latest, true);
const isBroken = (sf: ts.SourceFile) => (sf as unknown as { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics.length > 0;
const isDeclaration = (s: ts.Statement) =>
  ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s) || ts.isEnumDeclaration(s) || ts.isVariableStatement(s);
const inClass = (code: string) => `class Snippet {\n${code}\n}`;

/** Removes the indentation all lines share. The first line of a selection may start in the middle. */
function dedent(text: string, firstIndent: string): string {
  const lines = (firstIndent + text).split(/\r?\n/);
  const indents = lines.filter((l) => l.trim()).map((l) => /^[ \t]*/.exec(l)![0]);
  const shared = indents.reduce((a, b) => {
    let n = 0;
    while (n < a.length && a[n] === b[n]) n++;
    return a.slice(0, n);
  });
  return lines.map((l) => (l.trim() ? l.slice(shared.length) : "")).join("\n").trim();
}

/** One level of indentation in this code, or `fallback` when nothing is indented. */
function indentOf(code: string, fallback: string): string {
  // A single space is the alignment of a comment, not a level.
  const levels = code.split("\n").map((l) => /^(?:\t| {2,})/.exec(l)?.[0]).filter((l) => l !== undefined);
  return levels.length === 0 ? fallback : levels.reduce((a, b) => (b.length < a.length ? b : a));
}

export function createSnippets(project: GeneratorContext, tools: GeneratorTools) {
  const absolute = (path: string) => posix.join(project.root, path);

  // ---- saving ----

  /** The code to save: the selection, or the whole declaration of a symbol. */
  function source(request: SaveRequest): { sf: ts.SourceFile; start: number; end: number } {
    if (request.symbol) {
      const wanted = request.symbol.toLowerCase();
      const all = [...project.declared().values()];
      const exact = all.filter((s) => s.qualified === request.symbol);
      const found = exact.length > 0 ? exact : all.filter((s) => s.qualified.toLowerCase() === wanted || s.name.toLowerCase() === wanted);
      if (found.length > 1) throw new Refusal(`Several things are called ${request.symbol}: ${found.slice(0, 6).map((s) => s.qualified).join(", ")}${found.length > 6 ? ", …" : ""}. Name one of them, or click inside it and ask "save this as a snippet called ${request.name}".`);
      if (found.length === 0) throw new Refusal(`I couldn't find ${request.symbol} in this project. Select the code instead and ask "save this as a snippet called ${request.name}".`);
      const d = project.changeable(found[0]!.qualified);
      if (typeof d === "string") throw new Refusal(`${d} Select the code instead.`);
      const sf = d.node.getSourceFile();
      const node = ts.isVariableDeclaration(d.node) ? d.node.parent.parent : ts.isClassElement(d.node) || ts.isTypeElement(d.node) ? d.node : ts.findAncestor(d.node, (n) => n.parent === sf)!;
      return { sf, start: node.getStart(sf, true), end: node.getEnd() };
    }
    const { file, selection } = request;
    const sf = file && project.projectFiles.has(absolute(file)) ? project.program().getSourceFile(absolute(file)) : undefined;
    if (!sf || !selection) throw new Refusal("Select the code to save, or click inside a function or class, and ask again.");
    const lines = sf.getLineStarts();
    const at = (p: { line: number; column: number }) => Math.min((lines[p.line - 1] ?? sf.text.length) + p.column - 1, sf.text.length);
    let [start, end] = [at(selection.start), at(selection.end)];
    if (sf.text.slice(start, end) !== selection.text) throw new Refusal("The file changed since it was last saved. Save it and ask again.");
    while (start < end && /\s/.test(sf.text[start]!)) start++;
    while (end > start && /\s/.test(sf.text[end - 1]!)) end--;
    if (start === end) throw new Refusal("The selection is empty.");
    return { sf, start, end };
  }

  /** Package imports the code uses, and names from the project that are not part of it. */
  function dependencies(sf: ts.SourceFile, start: number, end: number): { imports: SnippetImport[]; needs: string[] } {
    const checker = project.program().getTypeChecker();
    const imports = new Map<string, SnippetImport>();
    const needs = new Set<string>();
    // Names of the platform, such as `window`, exist everywhere, also when a script adds to them.
    const builtIn = new Set(["window", "globalThis", "self", "global", "document", "module", "exports", "require", "process", "undefined"]);
    const isLocal = (specifier: ts.Expression) => {
      const text = ts.isStringLiteralLike(specifier) ? specifier.text : "";
      const file = checker.getSymbolAtLocation(specifier)?.declarations?.[0]?.getSourceFile().fileName;
      return text.startsWith(".") || (file !== undefined && project.projectFiles.has(posixPath(file)));
    };
    const visit = (n: ts.Node): void => {
      if (n.getEnd() <= start || n.getStart(sf) >= end) return;
      ts.forEachChild(n, visit);
      if (!ts.isIdentifier(n) || n.getStart(sf) < start || n.getEnd() > end) return;
      if ((ts.isPropertyAccessExpression(n.parent) && n.parent.name === n) || (ts.isQualifiedName(n.parent) && n.parent.right === n)) return;
      const symbol = ts.isShorthandPropertyAssignment(n.parent) ? checker.getShorthandAssignmentValueSymbol(n.parent) : checker.getSymbolAtLocation(n);
      if (builtIn.has(n.text) && !symbol?.declarations?.some((x) => x.getSourceFile() === sf && !ts.isIdentifier(x) && !ts.isPropertyAccessExpression(x))) return;
      const d = symbol?.declarations?.find((x) => x.getSourceFile() === sf);
      if (!d) {
        // Scripts share their top-level names with the whole project.
        if (symbol?.declarations?.some((x) => project.projectFiles.has(posixPath(x.getSourceFile().fileName))) && !ts.isPropertyAssignment(n.parent)) needs.add(n.text);
        return;
      }
      if (d.getStart(sf) >= start && d.getEnd() <= end) return;
      const statement = ts.findAncestor(d, ts.isImportDeclaration);
      const typeOnly = statement?.importClause?.isTypeOnly || (ts.isImportSpecifier(d) && d.isTypeOnly) ? { typeOnly: true } : {};
      if (statement) {
        if (isLocal(statement.moduleSpecifier)) return void needs.add(n.text);
        const module = (statement.moduleSpecifier as ts.StringLiteral).text;
        if (ts.isNamespaceImport(d)) imports.set(n.text, { module, kind: "namespace", local: n.text, ...typeOnly });
        else if (ts.isImportSpecifier(d)) imports.set(n.text, { module, kind: "named", name: (d.propertyName ?? d.name).text, local: n.text, ...typeOnly });
        else imports.set(n.text, { module, kind: "default", local: n.text, ...typeOnly });
        return;
      }
      const variable = ts.findAncestor(d, ts.isVariableDeclaration);
      if (variable?.initializer && isRequireCall(variable.initializer)) {
        // `require("fs").promises` reads one name of the package.
        const property = ts.isPropertyAccessExpression(variable.initializer) ? variable.initializer.name.text : undefined;
        const call = (property === undefined ? variable.initializer : (variable.initializer as ts.PropertyAccessExpression).expression) as ts.CallExpression;
        const specifier = call.arguments[0]!;
        const isDirect = d === variable || (property === undefined && ts.isBindingElement(d) && d.parent.parent === variable && !d.dotDotDotToken);
        if (!ts.isStringLiteralLike(specifier) || !isDirect || isLocal(specifier)) return void needs.add(n.text);
        const name = property ?? (ts.isBindingElement(d) ? (d.propertyName ?? d.name).getText(sf) : undefined);
        imports.set(n.text, { module: specifier.text, local: n.text, ...(name === undefined ? { kind: "default" } : { kind: "named", name }) });
        return;
      }
      // Object and class members are reached through a value, not by name.
      if (!ts.isClassElement(d) && !ts.isTypeElement(d) && !ts.isPropertyAssignment(d)) needs.add(n.text);
    };
    visit(sf);
    return { imports: [...imports.values()], needs: [...needs] };
  }

  function save(request: SaveRequest): SaveResult {
    const { sf, start, end } = source(request);
    if (end - start > MAX_LENGTH) throw new Refusal("That is too much code for one snippet. Save a smaller part.");
    const lineStart = sf.text.lastIndexOf("\n", start - 1) + 1;
    const lead = sf.text.slice(lineStart, start);
    let code = dedent(sf.text.slice(start, end), /^\s*$/.test(lead) ? lead : "");
    const extension = posix.extname(sf.fileName);

    const alone = parse(code, extension);
    const wrapped = parse(inClass(code), extension);
    const owner = wrapped.statements[0];
    let kind: Snippet["kind"];
    let main: string | undefined;
    let exported = false;
    const isMember = !isBroken(wrapped) && wrapped.statements.length === 1 && owner !== undefined && ts.isClassDeclaration(owner) && owner.members.length > 0;
    const enclosing = ts.findAncestor(nodeAt(sf, start), (n) => n.getStart(sf) < start && (ts.isClassLike(n) || ts.isFunctionLike(n)));
    if (isMember && (isBroken(alone) || (enclosing && ts.isClassLike(enclosing)))) {
      kind = "members";
      const [first] = (owner as ts.ClassDeclaration).members;
      if (first?.name && ts.isIdentifier(first.name)) main = first.name.text;
    } else if (isBroken(alone) || alone.statements.length === 0) {
      throw new Refusal("That is not complete code: it starts or ends in the middle of something. Select whole lines and ask again.");
    } else {
      if (alone.statements.some(ts.isImportDeclaration)) throw new Refusal("Leave the imports out of the selection. KODA remembers the ones the code needs.");
      kind = alone.statements.every(isDeclaration) && !(enclosing && ts.isFunctionLike(enclosing) && alone.statements.every(ts.isVariableStatement)) ? "declarations" : "statements";
      const [first] = alone.statements;
      const named = ts.isVariableStatement(first!) ? first.declarationList.declarations[0]!.name : (first as ts.FunctionDeclaration).name;
      if (named && ts.isIdentifier(named)) main = named.text;
      if (kind === "declarations" && alone.statements.length === 1) {
        // How a file exports is decided where the snippet is used.
        const modifiers = ts.canHaveModifiers(first!) ? (ts.getModifiers(first!) ?? []) : [];
        const words = modifiers.filter((m) => m.kind === ts.SyntaxKind.ExportKeyword || m.kind === ts.SyntaxKind.DefaultKeyword);
        exported = words.length > 0 || (main !== undefined && project.declared().get(main)?.node.getSourceFile() === sf && project.declared().get(main)!.exported);
        for (const word of [...words].reverse()) code = code.slice(0, word.getStart(alone)) + code.slice(word.getEnd()).replace(/^\s+/, "");
      }
    }
    const { imports, needs } = dependencies(sf, start, end);
    return {
      ok: true,
      snippet: { name: request.name, code, extension, kind, ...(main ? { main } : {}), ...(exported ? { exported } : {}), imports, indent: indentOf(code, tools.styleOf(posixPath(sf.fileName), sf.text).unit) },
      needs,
    };
  }

  // ---- adding ----

  /** Renames the snippet's own main symbol, and only that, wherever the snippet uses it. */
  function renamed(snippet: Snippet, to: string): string {
    if (!snippet.main) throw new Refusal(`The snippet "${snippet.name}" has nothing to name. Ask "add ${snippet.name}" instead.`);
    if (to === snippet.main) return snippet.code;
    const [before, after] = snippet.kind === "members" ? ["class Snippet {\n", "\n}"] : ["", ""];
    const text = before + snippet.code + after;
    const file = `/snippet${snippet.extension}`;
    const service = ts.createLanguageService({
      getScriptFileNames: () => [file],
      getScriptVersion: () => "0",
      getScriptSnapshot: (f) => (f === file ? ts.ScriptSnapshot.fromString(text) : undefined),
      getCurrentDirectory: () => "/",
      getCompilationSettings: () => ({ noLib: true, noResolve: true, allowJs: true, types: [], jsx: ts.JsxEmit.Preserve }),
      getDefaultLibFileName: () => "",
      fileExists: (f) => f === file,
      readFile: (f) => (f === file ? text : undefined),
    });
    const sf = service.getProgram()!.getSourceFile(file)!;
    const first = snippet.kind === "members" ? (sf.statements[0] as ts.ClassDeclaration).members[0]! : sf.statements[0]!;
    const name = ts.isVariableStatement(first) ? first.declarationList.declarations[0]!.name : (first as ts.FunctionDeclaration).name!;
    const taken = boundNames(sf).includes(to);
    if (taken) throw new Refusal(`The snippet already uses the name ${to}.`);
    const places = service.findRenameLocations(file, name.getStart(sf), false, false, { providePrefixAndSuffixTextForRename: true }) ?? [];
    service.dispose();
    const out = [...places].sort((a, b) => b.textSpan.start - a.textSpan.start).reduce((t, p) => t.slice(0, p.textSpan.start) + (p.prefixText ?? "") + to + (p.suffixText ?? "") + t.slice(p.textSpan.start + p.textSpan.length), text);
    return out.slice(before.length, out.length - after.length);
  }

  const reindent = (code: string, from: string, style: Style) =>
    code.split("\n").map((line) => {
      let depth = 0;
      while (from && line.startsWith(from, depth * from.length)) depth++;
      return style.unit.repeat(depth) + line.slice(depth * from.length);
    });

  function withImports(text: string, file: string, imports: readonly SnippetImport[], style: Style): string {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const bound = boundNames(sf);
    const q = style.preferences.quotePreference === "single" ? "'" : '"';
    const commonJs = style.js && !file.endsWith(".mjs") && (file.endsWith(".cjs") || tools.isCommonJs(text));
    const lines = imports.filter((i) => !bound.includes(i.local) && !(style.js && i.typeOnly)).map((i) => {
      const named = i.kind === "named" ? (i.name === i.local ? i.local : `${i.name}${commonJs ? ":" : " as"} ${i.local}`) : "";
      if (commonJs) return `const ${named ? `{ ${named} }` : i.local} = require(${q}${i.module}${q})${style.semi}`;
      return `import ${i.typeOnly ? "type " : ""}${named ? `{ ${named} }` : i.kind === "namespace" ? `* as ${i.local}` : i.local} from ${q}${i.module}${q}${style.semi}`;
    });
    if (lines.length === 0) return text;
    const block = lines.join(style.newLine);
    const last = sf.statements.filter((s) => ts.isImportDeclaration(s) || (ts.isVariableStatement(s) && s.declarationList.declarations.every((d) => d.initializer && isRequireCall(d.initializer)))).at(-1);
    if (last) return `${text.slice(0, last.getEnd())}${style.newLine}${block}${text.slice(last.getEnd())}`;
    const at = sf.statements[0]?.getStart(sf, true) ?? 0;
    return `${text.slice(0, at)}${block}${style.newLine}${style.newLine}${text.slice(at)}`;
  }

  /** Puts statements after the one the cursor is in, at its level. */
  function atCursor(sf: ts.SourceFile, position: number, lines: readonly string[], style: Style): string {
    const text = sf.text;
    type Holder = ts.SourceFile | ts.Block | ts.ModuleBlock | ts.CaseOrDefaultClause;
    let holder: Holder = sf;
    const visit = (n: ts.Node): void => {
      if (position <= n.getStart(sf) || position >= n.getEnd()) return;
      if (ts.isBlock(n) || ts.isModuleBlock(n)) holder = n;
      ts.forEachChild(n, visit);
    };
    ts.forEachChild(sf, visit);
    const statements: readonly ts.Statement[] = (holder as Holder).statements;
    const lineIndent = (at: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf("\n", at - 1) + 1))![0];
    const before = statements.filter((s) => s.getStart(sf) <= position).at(-1);
    const isFile = holder === (sf as Holder);
    const inner = statements[0] ? lineIndent(statements[0].getStart(sf)) : isFile ? "" : lineIndent((holder as ts.Node).getStart(sf)) + style.unit;
    const block = lines.map((l) => (l ? inner + l : l)).join(style.newLine);
    if (before) {
      const at = before.getEnd() + /^[^\r\n}]*/.exec(text.slice(before.getEnd()))![0].length;
      const tail = /^\r?\n|^$/.test(text.slice(at)) ? "" : style.newLine + lineIndent(before.getStart(sf));
      return `${text.slice(0, at).trimEnd()}${style.newLine}${block}${tail}${text.slice(at)}`;
    }
    if (isFile) return statements.length === 0 ? `${text.trimEnd()}${text.trim() ? style.newLine : ""}${block}${style.newLine}` : `${text.slice(0, statements[0]!.getStart(sf, true))}${block}${style.newLine}${text.slice(statements[0]!.getStart(sf, true))}`;
    const open = (holder as ts.Node).getStart(sf) + 1;
    const rest = text.slice(open).replace(/^[ \t]*(?:\r?\n)?/, "");
    return `${text.slice(0, open)}${style.newLine}${block}${style.newLine}${rest.startsWith("}") ? lineIndent(open - 1) : ""}${rest}`;
  }

  function add(snippet: Snippet, request: AddRequest): ProducerResult {
    if (request.as) tools.checkName(request.as, snippet.kind === "members");
    const code = request.as ? renamed(snippet, request.as) : snippet.code;
    const main = request.as ?? snippet.main;
    const current = request.currentFile && project.projectFiles.has(absolute(request.currentFile)) ? absolute(request.currentFile) : undefined;
    const target = request.to ? project.changeable(request.to) : undefined;
    if (typeof target === "string") throw new Refusal(target);
    if (target && snippet.kind !== "members") throw new Refusal(`The snippet "${snippet.name}" is not a method or field, so it can't go into ${request.to}.`);
    const file = target ? absolute(target.file) : request.path ? absolute(request.path) : current;
    if (!file) throw new Refusal(`Open the file it should go into, or name it, e.g. "add ${snippet.name} in src/${snippet.name.replace(/ /g, "-")}${snippet.extension}".`);
    const known = project.projectFiles.has(file);
    if (!known && existsSync(file)) throw new Refusal(`${project.relative(file)} exists, but it is not part of the files KODA analyses.`);
    if (!known && snippet.kind !== "declarations") throw new Refusal(`${project.relative(file)} doesn't exist yet. Open the file this should go into.`);
    const base = known ? project.read(file) : undefined;
    const sf = known ? project.program().getSourceFile(file) : undefined;
    const style = tools.styleOf(file, base);
    if (style.js && !JS.test(snippet.extension) && usesTypes(code, snippet)) throw new Refusal(`The snippet "${snippet.name}" was saved from TypeScript and uses types, which ${project.relative(file)} can't contain.`);

    const lines = reindent(code, snippet.indent, style);
    const cursor = sf && file === current && request.cursor ? Math.min((sf.getLineStarts()[request.cursor.line - 1] ?? sf.text.length) + request.cursor.column - 1, sf.text.length) : undefined;
    let text: string;
    if (snippet.kind === "members") {
      const owner = target ? target.node : cursor === undefined ? undefined : ts.findAncestor(nodeAt(sf!, cursor), ts.isClassLike);
      if (!owner || !ts.isClassLike(owner)) throw new Refusal(`"${snippet.name}" belongs in a class. Click inside one, or name it, e.g. "add ${snippet.name} to Player".`);
      if (main && owner.members.some((m) => m.name && ts.isIdentifier(m.name) && m.name.text === main)) throw new Refusal(clash(snippet, main, `The class ${owner.name?.text ?? ""}`));
      const first = parse(inClass(code), snippet.extension).statements[0] as ts.ClassDeclaration;
      text = tools.insertMember(base!, owner, lines, first.members.every(ts.isPropertyDeclaration), style);
    } else if (snippet.kind === "statements") {
      if (cursor === undefined) throw new Refusal("Open the file and click where it should go, then ask again.");
      text = atCursor(sf!, cursor, lines, style);
    } else {
      const names = sf ? boundNames(sf).concat(sf.statements.flatMap((s) => (isDeclaration(s) && !ts.isVariableStatement(s) && (s as ts.ClassDeclaration).name ? [(s as ts.ClassDeclaration).name!.text] : []))) : [];
      if (main && names.includes(main)) throw new Refusal(clash(snippet, main, project.relative(file)));
      const parsed = parse(code, snippet.extension);
      const [first] = parsed.statements;
      // In a new file nothing else could use it.
      if ((snippet.exported || (!known && parsed.statements.length === 1)) && main && first) {
        const at = parsed.getLineAndCharacterOfPosition(first.getStart(parsed)).line;
        text = tools.appendDeclaration(file, base, main, lines, at, style);
      } else {
        if (/^export\b/m.test(code) && base && tools.isCommonJs(base)) throw new Refusal(`The snippet uses "export", but ${project.relative(file)} exports with module.exports.`);
        text = base?.trim() ? `${base.trimEnd()}${style.newLine}${style.newLine}${lines.join(style.newLine)}${style.newLine}` : lines.join(style.newLine) + style.newLine;
      }
    }
    text = tools.complete(file, base, withImports(text, file, snippet.imports, style), style);
    const title = `Add your snippet "${snippet.name}"${request.as ? ` as ${request.as}` : ""} in ${project.relative(file)}`;
    return { ...tools.done(tools.changesetFor(file, base, text, title), false), title };
  }

  const clash = (snippet: Snippet, main: string, where: string) => `${where.trim()} already has something called ${main}. Give this one another name, e.g. "add ${snippet.name} called ${main}2".`;
  return { save, add };
}

/** Whether the code has syntax that JavaScript files can't contain. */
function usesTypes(code: string, snippet: Snippet): boolean {
  const text = snippet.kind === "members" ? inClass(code) : code;
  const file = "/snippet.jsx";
  const host: ts.CompilerHost = {
    getSourceFile: (f) => (f === file ? ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true) : undefined),
    getDefaultLibFileName: () => "",
    writeFile: () => undefined,
    getCurrentDirectory: () => "/",
    getCanonicalFileName: (f) => f,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: (f) => f === file,
    readFile: () => undefined,
  };
  return ts.createProgram([file], { allowJs: true, noLib: true, noResolve: true, types: [], jsx: ts.JsxEmit.Preserve }, host).getSyntacticDiagnostics().length > 0;
}

function nodeAt(sf: ts.SourceFile, position: number): ts.Node {
  let found: ts.Node = sf;
  const visit = (n: ts.Node): void => {
    if (position < n.getStart(sf) || position > n.getEnd()) return;
    found = n;
    ts.forEachChild(n, visit);
  };
  ts.forEachChild(sf, visit);
  return found;
}
