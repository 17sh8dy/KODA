/**
 * Writes new classes, functions, methods and fields in the project's own style (ADR 0013). KODA
 * writes the outline; required members and imports come from the compiler's own fixes. Everything
 * is computed in memory and returned as a changeset for the user to approve.
 */
import { existsSync } from "node:fs";
import { posix } from "node:path";
import { editFile, type Changeset, type Conventions, type CreateRequest, type FileOperation, type ModifiableProject, type ProducerResult, type RecipeRequest } from "@koda/core";
import ts from "typescript";
import { assignedFunction, exportTarget, isRequireCall } from "./commonjs.js";
import type { Declared } from "./project.js";
import { ADDONS, recipeFor, type Recipe } from "./recipes.js";
import { createStyles, type Style } from "./style.js";

export interface GeneratorContext {
  readonly root: string;
  readonly program: () => ts.Program;
  readonly service: ts.LanguageService;
  /** Absolute paths. */
  readonly projectFiles: ReadonlySet<string>;
  readonly relative: (file: string) => string;
  readonly read: (file: string) => string | undefined;
  readonly conventions: () => Conventions;
  readonly changeable: (qualifiedName: string) => Declared | string;
  readonly declared: () => ReadonlyMap<string, Declared>;
  /** Every source file in the folder, including those the config leaves out. */
  readonly allFiles: () => readonly string[];
  readonly withChangeset: <T>(changeset: Changeset, work: () => T) => T;
}

/** A problem to tell the user about, instead of a change. */
export class Refusal extends Error {}

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const JS = /\.(?:[cm]?js|jsx)$/;
const PLACEHOLDER = 'throw new Error("Not implemented.");';
const IMPORT_FIX = `import`;
/** Compiler fixes that complete an outline; everything else is left to the user. */
const COMPLETIONS = new Set([IMPORT_FIX, "fixClassIncorrectlyImplementsInterface", "fixClassDoesntImplementInheritedAbstractMember"]);
const MAX_COMPLETIONS = 20;

type TopLevel = "class" | "interface" | "enum" | "function";

/** Building blocks shared with snippets. */
export interface GeneratorTools {
  styleOf(file: string, base: string | undefined): Style;
  checkName(name: string, isMember: boolean): void;
  isCommonJs(text: string): boolean;
  appendDeclaration(file: string, base: string | undefined, name: string, lines: readonly string[], declarationAt: number, style: Style): string;
  insertMember(base: string, owner: ts.ClassLikeDeclaration | ts.InterfaceDeclaration, lines: readonly string[], isField: boolean, style: Style): string;
  complete(file: string, base: string | undefined, outline: string, style: Style): string;
  changesetFor(file: string, base: string | undefined, text: string, description: string): Changeset;
  done(changeset: Changeset, hasPlaceholder: boolean, notes?: readonly string[]): Extract<ProducerResult, { ok: true }>;
}

/** Turns a refusal into an answer. */
export function attempt<T>(work: () => T): T | { readonly ok: false; readonly reason: string } {
  try {
    return work();
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.message };
    throw error;
  }
}

export function createGenerator(project: GeneratorContext): Pick<ModifiableProject, "create" | "recipe"> & { readonly tools: GeneratorTools } {
  const styleOf = createStyles(project);

  const placeholder = (style: Style) => {
    const text = style.semi ? PLACEHOLDER : PLACEHOLDER.slice(0, -1);
    return style.preferences.quotePreference === "single" ? text.replace(/"/g, "'") : text;
  };

  // ---- reading what the user typed ----

  function checkName(name: string, isMember: boolean): void {
    const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, name.replace(/^#/, ""));
    const token = scanner.scan();
    const whole = scanner.getTokenEnd() === name.replace(/^#/, "").length;
    const reserved = token >= ts.SyntaxKind.FirstReservedWord && token <= ts.SyntaxKind.LastFutureReservedWord;
    // Members may use reserved words (`map.delete`), but a member called `constructor` is not one.
    if (!whole || token < ts.SyntaxKind.Identifier || (isMember ? name === "constructor" : reserved)) throw new Refusal(`"${name}" is not a valid name.`);
  }

  /** Parses a snippet that must be exactly one statement of the expected shape. */
  function parseOne<T extends ts.Statement>(text: string, is: (s: ts.Statement) => s is T, problem: string): T {
    const sf = ts.createSourceFile("snippet.ts", text, ts.ScriptTarget.Latest, true);
    const errors = (sf as unknown as { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics;
    const [only, ...rest] = sf.statements;
    if (errors.length > 0 || !only || rest.length > 0 || !is(only)) throw new Refusal(problem);
    return only;
  }

  interface Signature {
    /** `(a: number): string`, or `(a)` in JavaScript. */
    readonly text: string;
    /** Extra documentation lines (JavaScript types). */
    readonly tags: readonly string[];
    readonly isAsync: boolean;
  }

  function signature(request: CreateRequest, js: boolean): Signature {
    const parameters = request.parameters ?? "";
    const type = request.type ?? "";
    const problem = `I couldn't read (${parameters})${type ? `: ${type}` : ""} as parameters and a return type.`;
    const fn = parseOne(`declare function f(${parameters}): ${type || "void"};`, ts.isFunctionDeclaration, problem);
    if (fn.body) throw new Refusal(problem);
    const sf = fn.getSourceFile();
    const isAsync = /^Promise\s*</.test(type);
    if (!js) return { text: `(${parameters}): ${type || "void"}`, tags: [], isAsync };
    const tags = fn.parameters.filter((p) => p.type).map((p) => `@param {${p.type!.getText(sf)}} ${p.questionToken ? `[${p.name.getText(sf)}]` : p.name.getText(sf)}`);
    if (type) tags.push(`@returns {${type}}`);
    const plain = fn.parameters.map((p) => `${p.dotDotDotToken ? "..." : ""}${p.name.getText(sf)}${p.initializer ? ` = ${p.initializer.getText(sf)}` : ""}`);
    return { text: `(${plain.join(", ")})`, tags, isAsync };
  }

  function documentation(purpose: string | undefined, tags: readonly string[], style: Style): string[] {
    const text = purpose?.replace(/\*\//g, "").replace(/^(?:that|which|to|for)\s+/i, "").trim();
    const lines = [...(text ? [`${text.charAt(0).toUpperCase()}${text.slice(1)}.`] : []), ...tags];
    if (lines.length === 0) return [];
    return lines.length === 1 ? [`/** ${lines[0]} */`] : ["/**", ...lines.map((l) => ` * ${l}`), " */"];
  }

  // ---- where new code goes ----

  const absolute = (path: string) => posix.join(project.root, path);
  const isCommonJs = (text: string) => /\bmodule\.exports\b|^\s*exports\.\w+\s*=/m.test(text);
  const isEsModule = (sf: ts.SourceFile) => sf.statements.some((s) => ts.isImportDeclaration(s) || ts.isExportDeclaration(s) || ts.isExportAssignment(s) || (ts.canHaveModifiers(s) && ts.getModifiers(s)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)));

  /** File name for a new class or function, cased like the project's other files of that kind. */
  function fileNameFor(name: string, kind: TopLevel): string {
    const words = name.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(/[\s_]+/).filter(Boolean);
    const forms = (parts: string[]) => ({ same: parts.join(""), kebab: parts.join("-").toLowerCase(), snake: parts.join("_").toLowerCase(), lower: parts.join("").toLowerCase() });
    const votes = { same: 0, kebab: 0, snake: 0, lower: 0 };
    for (const d of project.declared().values()) {
      if ((d.kind === "function") !== (kind === "function") || d.kind === "variable" || d.container) continue;
      const stem = posix.basename(d.file).replace(SOURCE, "");
      const parts = d.name.replace(/([a-z\d])([A-Z])/g, "$1 $2").split(" ");
      const f = forms(parts);
      // One-word names only tell capitalized from lower case.
      if (stem === f.same) votes.same++;
      else if (stem === f.kebab) votes[parts.length > 1 ? "kebab" : "lower"]++;
      else if (stem === f.snake) votes.snake++;
      else if (stem === f.lower) votes.lower++;
    }
    const lowerIsKebab = votes.lower > 0 && votes.kebab >= votes.snake;
    const best = (Object.keys(votes) as (keyof typeof votes)[]).reduce((a, b) => (votes[b] > votes[a] ? b : a));
    const form = best === "lower" && lowerIsKebab ? "kebab" : best;
    return form === "same" ? name : forms(words)[form];
  }

  /** Extension of new files: like the open file, else like most of the project. */
  function extensionFor(current: string | undefined): string {
    const plain = (file: string) => posix.extname(file).replace(/x$/, "");
    if (current) return plain(current);
    const counts = new Map<string, number>();
    for (const f of project.projectFiles) counts.set(plain(f), (counts.get(plain(f)) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ".ts";
  }

  function mainFolder(kind: TopLevel): string {
    const counts = new Map<string, number>();
    for (const d of project.declared().values()) {
      if (d.kind === (kind === "enum" ? "type" : kind) && !d.container) counts.set(posix.dirname(d.file), (counts.get(posix.dirname(d.file)) ?? 0) + 1);
    }
    const [top, second] = [...counts].sort((a, b) => b[1] - a[1]);
    if (top && (!second || top[1] > second[1])) return top[0];
    if (existsSync(absolute("src"))) return "src";
    if (top) throw new Refusal(`Say which folder it belongs in, e.g. "in ${top[0] === "." ? second![0] : top[0]}/", or open a file next to it first.`);
    return ".";
  }

  /** Absolute path of the file a new class or function is written to. */
  function destination(request: CreateRequest, kind: TopLevel): string {
    const current = request.currentFile && project.projectFiles.has(absolute(request.currentFile)) ? request.currentFile : undefined;
    if (request.here) {
      if (!current) throw new Refusal("The open file is not part of this project. Open the file you mean, or name it.");
      return absolute(current);
    }
    if (request.path && SOURCE.test(request.path)) return absolute(request.path);
    if (!request.path && kind === "function") {
      if (!current) throw new Refusal(`Say which file it belongs in, e.g. "in src/utils.ts", or open that file first.`);
      return absolute(current);
    }
    const folder = request.path ?? (current ? posix.dirname(current) : mainFolder(kind));
    return absolute(posix.join(folder, fileNameFor(request.name, kind) + extensionFor(current)));
  }

  // ---- text ----

  /** Adds a top-level declaration at the end of a file, exported the way that file exports. */
  function appendDeclaration(file: string, base: string | undefined, name: string, lines: readonly string[], declarationAt: number, style: Style): string {
    const nl = style.newLine;
    const siblings = [...project.projectFiles].filter((f) => JS.test(f)).map((f) => project.read(f) ?? "");
    const commonJs =
      style.js && !file.endsWith(".mjs") && (file.endsWith(".cjs") || (base ? isCommonJs(base) : siblings.filter(isCommonJs).length > siblings.length / 2));
    const sf = base === undefined ? undefined : ts.createSourceFile(file, base, ts.ScriptTarget.Latest, true);
    const isScript = sf !== undefined && sf.statements.length > 0 && !commonJs && !isEsModule(sf);
    const block = lines.map((line, i) => (i === declarationAt && !commonJs && !isScript ? `export ${line}` : line)).join(nl);
    if (!commonJs) return base === undefined || base.trim() === "" ? block + nl : `${base.trimEnd()}${nl}${nl}${block}${nl}`;

    // CommonJS: extend `module.exports = { … }` if there is one, and keep it last.
    const exportStatement = sf?.statements.find(
      (s): s is ts.ExpressionStatement => ts.isExpressionStatement(s) && ts.isBinaryExpression(s.expression) && exportTarget(s.expression.left) === "module",
    );
    if (base === undefined || base.trim() === "") return `${block}${nl}${nl}module.exports = { ${name} }${style.semi}${nl}`;
    const assigned = exportStatement && (exportStatement.expression as ts.BinaryExpression).right;
    if (exportStatement && assigned && ts.isObjectLiteralExpression(assigned)) {
      const last = assigned.properties.at(-1);
      const start = exportStatement.getStart(sf);
      const multiline = last && base.slice(assigned.getStart(sf), last.getStart(sf)).includes("\n");
      const at = last ? last.getEnd() : assigned.getStart(sf) + 1;
      const added = !last ? ` ${name} ` : multiline ? `,${nl}${style.unit}${name}` : `, ${name}`;
      const gap = start === 0 || /\n[ \t]*\r?\n$/.test(base.slice(0, start)) ? "" : nl;
      return `${base.slice(0, start)}${gap}${block}${nl}${nl}${base.slice(start, at)}${added}${base.slice(at)}`;
    }
    if (exportStatement) throw new Refusal(`${project.relative(file)} exports a single value, so nothing else can be exported from it. Name another file.`);
    return `${base.trimEnd()}${nl}${nl}${block}${nl}exports.${name} = ${name}${style.semi}${nl}`;
  }

  /** Adds a member to a class or interface body. Fields go after the last field, methods at the end. */
  function insertMember(base: string, owner: ts.ClassLikeDeclaration | ts.InterfaceDeclaration, lines: readonly string[], isField: boolean, style: Style): string {
    const nl = style.newLine;
    const sf = owner.getSourceFile();
    const lineStart = base.lastIndexOf("\n", owner.getStart(sf) - 1) + 1;
    const outer = /^[ \t]*/.exec(base.slice(lineStart))![0];
    const inner = outer + style.unit;
    const block = lines.map((l) => inner + l).join(nl);
    const members: readonly ts.Node[] = owner.members;
    const isFieldNode = (m: ts.Node) => ts.isPropertyDeclaration(m) || ts.isPropertySignature(m);
    const before = isField ? members.filter(isFieldNode).at(-1) : members.at(-1);
    const close = owner.getEnd() - 1;

    if (members.length === 0) {
      const open = base.lastIndexOf("{", close);
      const comments = base.slice(open + 1, close).trimEnd();
      return `${base.slice(0, open + 1)}${comments}${nl}${block}${nl}${outer}${base.slice(close)}`;
    }
    const spaced = !isField && !ts.isInterfaceDeclaration(owner);
    if (!before) {
      const first = members[0]!;
      const at = first.getFullStart();
      return `${base.slice(0, at)}${nl}${block}${nl}${base.slice(at)}`;
    }
    // Keep a comment that follows the member on its line.
    const lineEnd = /^[^\r\n}]*/.exec(base.slice(before.getEnd()))![0].length;
    const at = before.getEnd() + lineEnd;
    const rest = base.slice(at);
    const oneLine = !/^\r?\n/.test(rest);
    return `${base.slice(0, at).trimEnd()}${spaced ? nl : ""}${nl}${block}${oneLine ? nl + outer : ""}${oneLine ? rest.trimStart() : rest}`;
  }

  // ---- completing the outline with the compiler ----

  const changesetFor = (file: string, base: string | undefined, text: string, description: string): Changeset => ({
    description,
    operations: [difference(project.relative(file), base, text)],
  });

  /** Applies import and missing-member fixes until none is left. Only problems the new code caused. */
  function complete(file: string, base: string | undefined, outline: string, style: Style): string {
    const problems = () => project.service.getSemanticDiagnostics(file).filter((d) => d.category === ts.DiagnosticCategory.Error && d.start !== undefined);
    const key = (d: ts.Diagnostic) => `${d.code}\0${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`;
    const old = new Set(base === undefined ? [] : problems().map(key));
    let text = outline;
    for (let i = 0; i < MAX_COMPLETIONS; i++) {
      const next = project.withChangeset(changesetFor(file, base, text, "outline"), () => {
        for (const d of problems()) {
          if (old.has(key(d))) continue;
          const all = project.service.getCodeFixesAtPosition(file, d.start!, d.start! + d.length!, [d.code], style.format, style.preferences);
          const fixes = all.filter((fix) => COMPLETIONS.has(fix.fixName) && fix.changes.length === 1 && posixPath(fix.changes[0]!.fileName) === file);
          const imports = fixes.filter((fix) => fix.fixName === IMPORT_FIX);
          // Several places to import a name from: that is the user's choice.
          const local = imports.filter((fix) => fix.changes[0]!.textChanges.some((c) => /["']\.{1,2}\//.test(c.newText)));
          const chosen = imports.length > 0 ? (local.length === 1 ? local[0] : undefined) : fixes[0];
          if (chosen) return applyEdits(text, chosen.changes[0]!.textChanges);
        }
        return undefined;
      });
      if (next === undefined || next === text) return text;
      text = next;
    }
    return text;
  }

  // ---- the kinds of declaration ----

  /** The project's spelling of a type name, so "extends enemy" finds `Enemy`. */
  function typeName(name: string, kinds: readonly string[]): string {
    if (project.declared().has(name)) return name;
    const same = [...project.declared().values()].filter((d) => !d.container && kinds.includes(d.kind) && d.name.toLowerCase() === name.toLowerCase());
    return same.length === 1 ? same[0]!.name : name;
  }

  function topLevel(request: CreateRequest, kind: TopLevel): ProducerResult {
    const { name } = request;
    const existing = project.declared().get(name);
    if (existing) throw new Refusal(`${name} already exists in ${existing.file}.`);
    const file = destination(request, kind);
    const known = project.projectFiles.has(file);
    if (!known && existsSync(file)) throw new Refusal(`${project.relative(file)} exists, but it is not part of the files KODA analyses.`);
    const base = known ? project.read(file) : undefined;
    const style = styleOf(file, base);
    const sf = known ? project.program().getSourceFile(file) : undefined;
    const taken = sf?.statements.some((s) => ts.isImportDeclaration(s) || ts.isVariableStatement(s) ? importsName(s, name) : false);
    if (taken) throw new Refusal(`${project.relative(file)} already uses the name ${name}.`);

    const unexported = [request.extends, ...(request.implements ?? [])].flatMap((typed) => {
      const d = typed ? project.declared().get(typeName(typed, ["class", "interface", "type"])) : undefined;
      return d && !d.exported && absolute(d.file) !== file ? [`${d.name} is not exported from ${d.file}, so it can't be imported here. Export it first.`] : [];
    });

    let lines: string[];
    let doc: string[];
    if (style.js && (kind === "interface" || kind === "enum")) throw new Refusal(`JavaScript has no ${kind}s. Name a TypeScript file, or use a class.`);
    if (kind === "enum") {
      const members = request.members ?? [];
      if (members.length === 0) throw new Refusal(`Say its values, e.g. "create an enum ${name} with First, Second and Third".`);
      if (new Set(members).size !== members.length) throw new Refusal("The enum lists the same value twice.");
      const code = `enum ${name} { ${members.join(", ")} }`;
      parseOne(code, ts.isEnumDeclaration, `I couldn't read "${members.join(", ")}" as enum values.`);
      doc = documentation(request.purpose, [], style);
      lines = [...doc, `enum ${name} {`, ...members.map((m) => `${style.unit}${m},`), "}"];
    } else if (kind === "interface") {
      doc = documentation(request.purpose, [], style);
      lines = [...doc, `interface ${name}${request.extends ? ` extends ${typeName(request.extends, ["interface", "class"])}` : ""} {`, "}"];
    } else if (kind === "class") {
      if (style.js && request.implements?.length) throw new Refusal("JavaScript classes can't implement interfaces.");
      const heritage = [
        ...(request.extends ? [`extends ${typeName(request.extends, ["class"])}`] : []),
        ...(request.implements?.length ? [`implements ${request.implements.map((i) => typeName(i, ["interface", "type"])).join(", ")}`] : []),
      ];
      doc = documentation(request.purpose, [], style);
      lines = [...doc, `class ${[name, ...heritage].join(" ")} {`, "}"];
    } else {
      const s = signature(request, style.js);
      doc = documentation(request.purpose, s.tags, style);
      lines = [...doc, `${s.isAsync ? "async " : ""}function ${name}${s.text} {`, `${style.unit}${placeholder(style)}`, "}"];
    }
    const outline = appendDeclaration(file, base, name, lines, doc.length, style);
    const completed = complete(file, base, outline, style);
    // Nothing had to be added to the class: `{}` reads better than an empty block.
    const text = (kind === "class" || kind === "interface") && completed.includes(`{${style.newLine}}`) ? completed.replace(`${lines.at(-2)}${style.newLine}}`, `${lines.at(-2)}}`) : completed;
    return done(changesetFor(file, base, text, `Create ${name}`), kind === "function" || (kind === "class" && completed.includes("implemented.")), unexported);
  }

  function member(request: CreateRequest, kind: "method" | "field"): ProducerResult {
    const { name, target = "" } = request;
    const d = project.changeable(target);
    if (typeof d === "string") throw new Refusal(d);
    const owner = d.node;
    if (!ts.isClassLike(owner) && !ts.isInterfaceDeclaration(owner)) throw new Refusal(`${target} is not a class or interface.`);
    if (project.declared().has(`${target}.${name}`)) throw new Refusal(`${target}.${name} already exists.`);
    const source = owner.getSourceFile();
    const file = posixPath(source.fileName);
    const base = source.text;
    const style = styleOf(file, base);
    const isInterface = ts.isInterfaceDeclaration(owner);

    let lines: string[];
    if (kind === "method") {
      const s = signature(request, style.js);
      const doc = documentation(request.purpose, s.tags, style);
      lines = isInterface
        ? [...doc, `${name}${s.text}${style.semi}`]
        : [...doc, `${s.isAsync ? "async " : ""}${name}${s.text} {`, `${style.unit}${placeholder(style)}`, "}"];
    } else {
      if (isInterface && request.value) throw new Refusal("Interface fields can't have a starting value.");
      if (!style.js && !request.type && !request.value) throw new Refusal(`Say its type, e.g. "add a field ${name}: number to ${target}".`);
      if (style.js && !request.value) throw new Refusal(`Say its starting value, e.g. "add a field ${name} = 0 to ${target}".`);
      const value = request.value ?? (isInterface || !request.type ? undefined : startingValue(request.type));
      const code = `${name}${request.type && !style.js ? `: ${request.type}` : ""}${value ? ` = ${value}` : ""}`;
      const parsed = parseOne(`class C { ${code}; }`, ts.isClassDeclaration, `I couldn't read "${code}" as a field.`);
      if (parsed.members.length !== 1 || !ts.isPropertyDeclaration(parsed.members[0]!)) throw new Refusal(`I couldn't read "${code}" as a field.`);
      lines = [...documentation(request.purpose, request.type && style.js ? [`@type {${request.type}}`] : [], style), code + style.semi];
    }
    const text = complete(file, base, insertMember(base, owner, lines, kind === "field", style), style);
    return done(changesetFor(file, base, text, `Add ${target}.${name}`), kind === "method" && !isInterface);
  }

  // ---- test outlines ----

  const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;

  /** Where the project would keep tests for `file`: beside it, or in the folder of the nearest tests. */
  function testFileFor(file: string): string {
    const tests = project.allFiles().filter((f) => TEST_FILE.test(f));
    const infix = tests.filter((f) => /\.spec\./.test(f)).length > tests.length / 2 ? "spec" : "test";
    const extension = posix.extname(file);
    const name = `${posix.basename(file, extension)}.${infix}${extension.replace(/x$/, "")}`;
    const beside = (f: string) => [".ts", ".tsx", ".js", ".jsx", ".mts", ".mjs", ".cts", ".cjs"].some((e) => existsSync(f.replace(TEST_FILE, "") + e));
    if (tests.length === 0 || tests.filter(beside).length >= tests.length / 2) return posix.join(posix.dirname(file), name);
    const shared = (f: string) => {
      const [a, b] = [f.split("/"), file.split("/")];
      let n = 0;
      while (n < a.length && a[n] === b[n]) n++;
      return n;
    };
    const nearest = tests.filter((f) => !beside(f)).reduce((a, b) => (shared(b) > shared(a) ? b : a));
    return posix.join(posix.dirname(nearest), name);
  }

  /** Cases worth testing that can be read off the code: results, optional parameters and errors. */
  function casesOf(d: Declared): string[] {
    const checker = project.program().getTypeChecker();
    const body = ts.isFunctionLike(d.node) ? d.node : ts.isVariableDeclaration(d.node) ? d.node.initializer : assignedFunction(d.node);
    if (!body || !ts.isFunctionLike(body)) return [];
    const signature = checker.getSignatureFromDeclaration(body as ts.SignatureDeclaration);
    if (!signature) return [];
    const type = checker.typeToString(signature.getReturnType(), body, ts.TypeFormatFlags.NoTruncation);
    const empty = ["undefined", "null"].filter((t) => type.split(/\s*[|<>]\s*/).includes(t));
    const result = type.split(/\s*\|\s*/).filter((t) => !empty.includes(t)).join(" | ") || type;
    const cases = [/^(?:void|Promise<void>|any|undefined|never)$/.test(type) || type.length > 60 ? "does what it should" : `returns the right ${result}`];
    for (const p of body.parameters) if (p.questionToken || p.initializer) cases.push(`works without ${p.name.getText()}`);
    if (!/^(?:undefined|null)$/.test(type)) for (const t of empty) cases.push(`returns ${t} when there is no result`);
    const visit = (n: ts.Node): void => {
      if (ts.isFunctionLike(n)) return;
      if (ts.isThrowStatement(n)) {
        const message = ts.isNewExpression(n.expression) ? n.expression.arguments?.[0] : undefined;
        cases.push(message && ts.isStringLiteralLike(message) ? `throws "${message.text}"` : "throws on bad input");
      }
      ts.forEachChild(n, visit);
    };
    if ("body" in body && body.body) ts.forEachChild(body.body as ts.Node, visit);
    return [...new Set(cases)];
  }

  function tests(request: CreateRequest): ProducerResult {
    const d = project.changeable(request.name);
    if (typeof d === "string") throw new Refusal(d);
    if (d.kind !== "class" && d.kind !== "function" && d.kind !== "method") throw new Refusal("KODA can outline tests for functions, methods and classes.");
    const owner = d.container ? project.declared().get(d.container) : d;
    if (!owner?.exported) throw new Refusal(`${owner?.name ?? request.name} is not exported from ${d.file}, so a test can't use it.`);
    const framework = project.conventions().testFramework;
    if (framework === "none") throw new Refusal("I found no test framework (Vitest, Jest, Mocha or node:test) in this project's package.json or files.");

    const file = testFileFor(absolute(d.file));
    const known = project.projectFiles.has(file);
    if (!known && existsSync(file)) throw new Refusal(`${project.relative(file)} already exists, and it is not among the files KODA analyses.`);
    const base = known ? project.read(file) : undefined;
    const style = styleOf(file, base);
    const quote = (text: string) => {
      const q = style.preferences.quotePreference === "single" ? "'" : '"';
      return q + text.replace(/\\/g, "\\\\").replace(/\r?\n/g, " ").split(q).join(`\\${q}`) + q;
    };
    const members = d.kind === "class" ? [...project.declared().values()].filter((m) => m.container === d.name && m.file === d.file && m.kind === "method" && !isHidden(m.node)) : [];
    const cases = d.kind === "class" ? ["can be created", ...members.flatMap((m) => casesOf(m).map((c) => `${m.name}: ${c}`))] : casesOf(d);
    const todo = (text: string) => (framework === "mocha" ? `it(${quote(text)})` : `it.todo(${quote(text)})`);
    // Naming the group after the symbol itself keeps the test in step with later renames.
    const group = d.container ? `\`\${${d.container}.name}.${d.name}\`` : `${d.name}.name`;
    const block = [`describe(${group}, () => {`, ...cases.map((c) => `${style.unit}${todo(c)}${style.semi}`), `})${style.semi}`].join(style.newLine);

    if (base?.includes(`describe(${group},`)) throw new Refusal(`${project.relative(file)} already has tests for ${request.name}.`);
    const source = project.read(absolute(d.file)) ?? "";
    const runner = framework === "vitest" || framework === "node:test" ? framework : undefined;
    const commonJs = style.js && !file.endsWith(".mjs") && isCommonJs(source);
    const bound = base === undefined ? [] : boundNames(ts.createSourceFile(file, base, ts.ScriptTarget.Latest, true));
    const missing = ["describe", "it"].filter((name) => !bound.includes(name)).join(", ");
    const header = !runner || !missing ? "" : commonJs ? `const { ${missing} } = require(${quote(runner)})${style.semi}` : `import { ${missing} } from ${quote(runner)}${style.semi}`;
    const outline = base ? `${header}${header ? style.newLine : ""}${base.trimEnd()}${style.newLine}${style.newLine}${block}${style.newLine}` : `${header}${header ? style.newLine + style.newLine : ""}${block}${style.newLine}`;
    const text = complete(file, base, outline, style);
    return done(changesetFor(file, base, text, `Tests for ${request.name}`), false, ["The tests are a to-do list read from the code: write each check yourself."]);
  }

  // ---- ready-made code ----

  /** A template in the project's style: types only in TypeScript, then quotes, semicolons and indentation. */
  function styled(code: string, style: Style): string[] {
    let text = style.js ? code.replace(/«[^»]*»/g, "") : code.replace(/[«»]/g, "");
    if (style.preferences.quotePreference === "single") text = text.replace(/"/g, "'");
    if (!style.semi) text = text.replace(/;$/gm, "");
    return text.split("\n").map((line) => line.replace(/^(?: {2})+/, (spaces) => style.unit.repeat(spaces.length / 2)));
  }

  /** `@param` and `@returns` for JavaScript, read from the TypeScript form of a template. */
  function tagsOf(code: string): string[] {
    const sf = ts.createSourceFile("recipe.ts", code.replace(/[«»]/g, ""), ts.ScriptTarget.Latest, true);
    const [fn] = sf.statements;
    if (!fn || !ts.isFunctionDeclaration(fn)) return [];
    const variables = fn.typeParameters?.map((t) => `@template ${t.constraint ? `{${t.constraint.getText(sf)}} ` : ""}${t.name.text}`) ?? [];
    const parameters = fn.parameters.map((p) => `@param {${p.type!.getText(sf)}} ${p.questionToken ? `[${p.name.getText(sf)}]` : p.initializer ? `[${p.name.getText(sf)}=${p.initializer.getText(sf)}]` : p.name.getText(sf)}`);
    return [...variables, ...parameters, ...(fn.type && fn.type.kind !== ts.SyntaxKind.VoidKeyword ? [`@returns {${fn.type.getText(sf)}}`] : [])];
  }

  const isModule = (file: string, base: string | undefined, sf: ts.SourceFile | undefined) => base === undefined || base.trim() === "" || (!isCommonJs(base) && !file.endsWith(".cjs") && sf !== undefined && isEsModule(sf));

  /** Adds the Three.js imports a piece needs. The file may know Three.js by another name. */
  function withThree(text: string, file: string, addons: readonly string[], style: Style): string {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const imports = sf.statements.filter(ts.isImportDeclaration);
    const bound = boundNames(sf);
    const everywhere = [...project.projectFiles].map((f) => project.read(f) ?? "").join("\n");
    const folder = everywhere.includes("three/examples/jsm/") && !everywhere.includes("three/addons/") ? "three/examples/jsm/" : "three/addons/";
    const q = style.preferences.quotePreference === "single" ? "'" : '"';
    const lines = [
      ...(bound.includes("THREE") || !/\bTHREE\./.test(text) ? [] : [`import * as THREE from ${q}three${q}${style.semi}`]),
      ...addons.filter((name) => !bound.includes(name)).map((name) => `import { ${name} } from ${q}${folder}${ADDONS[name]!}${q}${style.semi}`),
    ];
    if (lines.length === 0) return text;
    const last = imports.at(-1);
    const block = lines.join(style.newLine);
    if (last) return `${text.slice(0, last.getEnd())}${style.newLine}${block}${text.slice(last.getEnd())}`;
    // Below a file comment or "use strict", above the first code.
    const first = sf.statements[0];
    const at = first ? first.getStart(sf, true) : 0;
    return `${text.slice(0, at)}${block}${style.newLine}${style.newLine}${text.slice(at)}`;
  }

  /** Whether the project can load Three.js, and what to do if not. */
  function threeSetup(js: boolean): string[] {
    const manifest = (() => {
      try {
        return JSON.parse(project.read(absolute("package.json")) ?? "{}") as Record<string, Record<string, string> | undefined>;
      } catch {
        return {};
      }
    })();
    const known = { ...manifest.dependencies, ...manifest.devDependencies, ...manifest.peerDependencies };
    const has = (name: string) => name in known || existsSync(absolute(`node_modules/${name}/package.json`));
    const missing = [...(has("three") ? [] : ["npm install three"]), ...(js || has("@types/three") ? [] : ["npm install -D @types/three"])];
    return missing.length > 0 ? [`This needs Three.js. Run in the terminal: ${missing.join(" and ")}`] : [];
  }

  /** The one scene, camera and renderer a file creates, when they live in the same block. */
  function sceneObjects(sf: ts.SourceFile, needs: readonly string[]): { names: Record<string, string>; last: ts.Statement; block: ts.Node } | undefined {
    const KINDS: Record<string, RegExp> = { scene: /^Scene$/, camera: /^PerspectiveCamera$/, renderer: /^(?:WebGL|WebGPU)Renderer$/ };
    const found: { kind: string; name: string; statement: ts.Statement }[] = [];
    const visit = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.isNewExpression(n.initializer)) {
        const made = n.initializer.expression.getText(sf).split(".").at(-1)!;
        const kind = needs.find((k) => KINDS[k]!.test(made));
        if (kind && ts.isVariableStatement(n.parent.parent)) found.push({ kind, name: n.name.text, statement: n.parent.parent });
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    const block = found[0]?.statement.parent;
    if (!block || found.length !== needs.length || new Set(found.map((f) => f.kind)).size !== needs.length || found.some((f) => f.statement.parent !== block)) return undefined;
    return { names: Object.fromEntries(found.map((f) => [f.kind, f.name])), last: found.reduce((a, b) => (b.statement.pos > a.statement.pos ? b : a)).statement, block };
  }

  /** Puts the lines right below the objects they use, or returns undefined when those are not there. */
  function inlined(recipe: Recipe, request: RecipeRequest, file: string, base: string, style: Style): string | undefined {
    const { inline } = recipe;
    const sf = project.program().getSourceFile(file);
    const at = inline && sf && sceneObjects(sf, inline.needs);
    if (!inline || !sf || !at) return undefined;
    const object = request.name ?? request.id;
    const declared = new Set<string>();
    const collect = (n: ts.Node): void => {
      if ((ts.isVariableDeclaration(n) || ts.isFunctionDeclaration(n) || ts.isParameter(n) || ts.isImportSpecifier(n)) && n.name && ts.isIdentifier(n.name)) declared.add(n.name.text);
      ts.forEachChild(n, collect);
    };
    collect(sf);
    const taken = inline.declares?.replace("OBJECT", object).split(" ").find((name) => declared.has(name));
    if (taken) throw new Refusal(`${project.relative(file)} already has something called ${taken}.${inline.declares === "OBJECT" ? ` Name the new one, e.g. "add a ${request.id} called ${request.id}2".` : ""}`);
    const code = inline.code.replace(/OBJECT/g, object).replace(/(?<![.\w"])(scene|camera|renderer)\b(?!:)/g, (word) => at.names[word] ?? word);
    const outer = /^[ \t]*/.exec(base.slice(base.lastIndexOf("\n", at.last.getStart(sf) - 1) + 1))![0];
    const lines = styled(code, style).map((line) => (line ? outer + line : line));
    const end = at.last.getEnd() + /^[^\r\n]*/.exec(base.slice(at.last.getEnd()))![0].length;
    return `${base.slice(0, end)}${style.newLine}${lines.join(style.newLine)}${base.slice(end)}`;
  }

  function recipe(request: RecipeRequest & { readonly currentFile?: string }): ProducerResult {
    if (request.unknown?.length) throw new Refusal(`KODA has no ready-made ${request.unknown.join(" or ")}. A scene can have lights, orbit controls, a cube, a sphere, a floor, a cylinder, a cone and a torus. The camera is always there.`);
    const found = recipeFor(request.id, request.parts);
    if (!found) throw new Refusal(`KODA has no ready-made code called ${request.id}.`);
    if (request.name) checkName(request.name, false);

    const current = request.currentFile && !request.path && project.projectFiles.has(absolute(request.currentFile)) ? absolute(request.currentFile) : undefined;
    if (current && found.inline) {
      const base = project.read(current) ?? "";
      const style = styleOf(current, base);
      const text = inlined(found, request, current, base, style);
      if (text !== undefined) {
        const usesGlobal = !isModule(current, base, project.program().getSourceFile(current));
        if (usesGlobal && found.addons?.length) throw new Refusal(`${project.relative(current)} is not a module, so it can't import ${found.addons.join(" and ")}.`);
        const title = `Add ${found.title} in ${project.relative(current)}`;
        return { ...done(changesetFor(current, base, usesGlobal ? text : withThree(text, current, found.addons ?? [], style), title), false, usesGlobal ? [] : threeSetup(style.js)), title };
      }
    }

    const name = request.name ?? found.name;
    const existing = project.declared().get(name);
    if (existing) throw new Refusal(`${name} already exists in ${existing.file}. To get another one, add a name, e.g. "called ${name}2".`);
    const place = { kind: "function" as const, name: request.id === "scene" ? (request.name ?? "scene") : name, ...(request.path ? { path: request.path } : {}), ...(request.here ? { here: true } : {}), ...(request.currentFile ? { currentFile: request.currentFile } : {}) };
    // A scene or a class gets its own file; helpers go into the open one.
    const own = request.id === "scene" || found.code.startsWith("class");
    const file = destination(place, own ? "class" : "function");
    const known = project.projectFiles.has(file);
    if (!known && existsSync(file)) throw new Refusal(`${project.relative(file)} exists, but it is not part of the files KODA analyses.`);
    const base = known ? project.read(file) : undefined;
    const sf = known ? project.program().getSourceFile(file) : undefined;
    if (sf && boundNames(sf).includes(name)) throw new Refusal(`${project.relative(file)} already uses the name ${name}.`);
    const style = styleOf(file, base);
    if (found.three && !isModule(file, base, sf)) throw new Refusal(`${project.relative(file)} is not an ES module, and Three.js has to be imported. Name a new file, e.g. "in ${posix.join(posix.dirname(project.relative(file)), `scene${posix.extname(file)}`)}".`);

    const code = found.code.replace(/\bNAME\b/g, name);
    const tags = style.js ? tagsOf(code) : [];
    const doc = tags.length === 0 ? [`/** ${found.doc} */`] : ["/**", ` * ${found.doc}`, ...tags.map((tag) => ` * ${tag}`), " */"];
    const written = appendDeclaration(file, base, name, [...doc, ...styled(code, style)], doc.length, found.three ? { ...style, js: false } : style);
    const text = found.three ? withThree(written, file, found.addons ?? [], style) : written;
    const title = `Create ${name}, ${found.title}, in ${project.relative(file)}`;
    return {
      ...done(changesetFor(file, base, text, title), false, found.three ? threeSetup(style.js) : []),
      title,
      notes: [`To use it: ${found.usage.replaceAll(found.name, name)}`],
    };
  }

  const isHidden = (node: ts.Node) => ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.PrivateKeyword || m.kind === ts.SyntaxKind.ProtectedKeyword);

  const done = (changeset: Changeset, hasPlaceholder: boolean, notes: readonly string[] = []): Extract<ProducerResult, { ok: true }> => ({
    ok: true,
    changeset,
    places: 1,
    warnings: [...notes, ...(hasPlaceholder ? ["Method and function bodies are placeholders: they throw an error until you write them."] : [])],
  });

  return {
    tools: { styleOf, checkName, isCommonJs, appendDeclaration, insertMember, complete, changesetFor, done },
    recipe: (request) => attempt(() => recipe(request)),
    create: (request) => attempt(() => {
      if (request.kind === "tests") return tests(request);
      const isMember = request.kind === "method" || request.kind === "field";
      checkName(request.name, isMember);
      return request.kind === "method" || request.kind === "field" ? member(request, request.kind) : topLevel(request, request.kind);
    }),
  };
}

export const posixPath = (p: string) => p.replace(/\\/g, "/");

/** An obvious empty value for simple types; anything else is the user's decision. */
function startingValue(type: string): string | undefined {
  if (type === "number") return "0";
  if (type === "string") return '""';
  if (type === "boolean") return "false";
  if (/^(?:readonly\s+)?[\w$.<>, ]+\[\]$/.test(type) || /^(?:Readonly)?Array<.*>$/.test(type)) return "[]";
  const collection = /^(Map|Set)<.*>$/.exec(type);
  if (collection) return `new ${collection[1]}()`;
  if (/\|\s*null\b|\bnull\s*\|/.test(type)) return "null";
  return undefined;
}

export function applyEdits(text: string, changes: readonly ts.TextChange[]): string {
  return [...changes]
    .sort((a, b) => b.span.start - a.span.start)
    .reduce((out, c) => out.slice(0, c.span.start) + c.newText + out.slice(c.span.start + c.span.length), text);
}

/** Whether an import (or `require`) statement brings in `name`. */
function importsName(statement: ts.ImportDeclaration | ts.VariableStatement, name: string): boolean {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.some((d) => d.initializer !== undefined && isRequireCall(d.initializer) && new RegExp(`(?<![\\w$])${name.replace(/\$/g, "\\$&")}(?![\\w$])`).test(d.name.getText()));
  }
  const clause = statement.importClause;
  const bindings = clause?.namedBindings;
  return clause?.name?.text === name || (bindings !== undefined && (ts.isNamespaceImport(bindings) ? bindings.name.text === name : bindings.elements.some((e) => e.name.text === name)));
}

/** Names a file imports, requires or declares at the top level. */
export function boundNames(sf: ts.SourceFile): string[] {
  const out: string[] = [];
  const add = (n: ts.Node): void => {
    if ((ts.isImportClause(n) || ts.isNamespaceImport(n) || ts.isImportSpecifier(n) || ts.isBindingElement(n) || ts.isVariableDeclaration(n) || ts.isFunctionDeclaration(n)) && n.name && ts.isIdentifier(n.name)) out.push(n.name.text);
    if (!ts.isFunctionLike(n)) ts.forEachChild(n, add);
  };
  for (const s of sf.statements) if (ts.isImportDeclaration(s) || ts.isVariableStatement(s) || ts.isFunctionDeclaration(s)) add(s);
  return out;
}

/** The operation that turns `base` into `text`, touching only the part that differs. */
export function difference(path: string, base: string | undefined, text: string): FileOperation {
  if (base === undefined) return { kind: "create", path, content: text };
  let start = 0;
  while (start < base.length && base[start] === text[start]) start++;
  let end = 0;
  while (end < base.length - start && end < text.length - start && base[base.length - 1 - end] === text[text.length - 1 - end]) end++;
  // Never split a line break.
  if (start > 0 && base[start - 1] === "\r") start--;
  if (end > 0 && base[base.length - end] === "\n" && base[base.length - end - 1] === "\r") end--;
  return editFile(path, base, [{ start, end: base.length - end, newText: text.slice(start, text.length - end) }]);
}
