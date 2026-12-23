/**
 * Fixes compiler errors (ADR 0014). Candidates come from the compiler's own code fixes; each is
 * applied in memory first and only offered when its error is gone and no other error appears.
 */
import { posix } from "node:path";
import type { Changeset, Conventions, DiagnosticInfo, FixRequest, FixResult, Location } from "@koda/core";
import ts from "typescript";
import { applyEdits, difference, posixPath } from "./create.js";
import type { Declared } from "./project.js";
import { createStyles, type Style } from "./style.js";

export interface FixerContext {
  readonly root: string;
  readonly program: () => ts.Program;
  readonly service: ts.LanguageService;
  /** Absolute paths. */
  readonly projectFiles: ReadonlySet<string>;
  readonly relative: (file: string) => string;
  readonly read: (file: string) => string | undefined;
  readonly conventions: () => Conventions;
  readonly declared: () => ReadonlyMap<string, Declared>;
  readonly withChangeset: <T>(changeset: Changeset, work: () => T) => T;
  /** Whether an error is reported to the user: most are not, in JavaScript without type checking. */
  readonly shown: (sf: ts.SourceFile, code: number) => boolean;
  /** Files that no package checks: not part of "the project" when fixing everything. */
  readonly leftOut: (file: string) => boolean;
  readonly location: (sf: ts.SourceFile, position: number) => Location;
}

const IMPORT = `import`;
const SPELLING = "spelling";
/** Fixes with one obvious meaning: also used when fixing many errors at once. */
const CLEAR = new Set([
  IMPORT, SPELLING, "addMissingAwait", "classSuperMustPrecedeThisAccess", "constructorForDerivedNeedSuperCall", "convertToTypeOnlyExport",
  "convertToTypeOnlyImport", "extendsInterfaceBecomesImplements", "fixClassDoesntImplementInheritedAbstractMember",
  "fixClassIncorrectlyImplementsInterface", "fixExpectedComma", "fixImportNonExportedMember", "fixOverrideModifier", "forgottenThisPropertyAccess", "unusedIdentifier",
]);
/** Fixes that settle something the author may have meant differently: only for a single error. */
const DECISIONS = new Set([
  "addMissingAsync", "addMissingConst", "addMissingNewOperator", "fixAwaitInSyncFunction", "fixConvertConstToLet", "fixMissingCallParentheses",
  "fixMissingFunctionDeclaration", "fixMissingMember", "fixMissingProperties", "fixNaNEquality", "fixReturnTypeInAsyncFunction", "inferFromUsage",
  "returnValueCorrect", "strictClassInitialization",
]);
/** "Cannot find name" and "did you mean": real mistakes, but also what untyped JavaScript globals look like. */
const NAME_ERRORS = new Set([2304, 2551, 2552]);
/** About settings or packages rather than code: JSX, module resolution, missing type definitions. */
const SETUP = new Set([1259, 1343, 1378, 2307, 2580, 2582, 2591, 2593, 2688, 2792, 2882, 5097, 6142, 7016, 17004]);
const MAY_REVEAL = new Set([IMPORT, "fixClassIncorrectlyImplementsInterface", "fixClassDoesntImplementInheritedAbstractMember"]);
const MAX_OPTIONS = 6;
const MAX_FIXES = 25;
/** How many errors one request looks into, so a project full of them still gets an answer. */
const MAX_EXAMINED = 200;
const MAX_PLACES = 20;

interface Problem {
  readonly file: string;
  readonly start: number;
  readonly length: number;
  readonly code: number;
  readonly message: string;
}

interface Candidate {
  readonly name: string;
  readonly label: string;
  /** New text of every file it changes. */
  readonly texts: ReadonlyMap<string, string>;
}

const skipKey = (p: Problem, at: Location) => `${keyOf(p)}\0${at.preview}`;
const keyOf = (p: Problem) => `${p.file}\0${p.code}\0${p.message}`;

export function createFixer(project: FixerContext): (request: FixRequest) => FixResult {
  const readStyle = createStyles(project);
  /** Reading the project's style looks at every file: once per request is enough. */
  const styles = new Map<string, Style>();
  const styleOf = (file: string): Style => {
    const text = project.read(file);
    // Files differ only in language and line endings.
    const key = `${/js/.test(posix.extname(file))} ${text?.includes("\r\n")}`;
    const style = styles.get(key) ?? readStyle(file, text);
    styles.set(key, style);
    return style;
  };
  const sourceOf = (file: string) => project.program().getSourceFile(file);

  function problemsIn(file: string): Problem[] {
    if (!project.projectFiles.has(file)) return [];
    return [...project.service.getSyntacticDiagnostics(file), ...project.service.getSemanticDiagnostics(file)]
      .filter((d) => d.category === ts.DiagnosticCategory.Error && d.start !== undefined)
      .map((d) => ({ file, start: d.start!, length: d.length ?? 0, code: d.code, message: ts.flattenDiagnosticMessageText(d.messageText, "\n") }))
      .sort((a, b) => a.start - b.start);
  }
  const isShown = (p: Problem) => project.shown(sourceOf(p.file)!, p.code);
  const locate = (p: Problem) => project.location(sourceOf(p.file)!, p.start);
  const describe = (p: Problem): DiagnosticInfo => ({ code: p.code, category: "error", message: p.message, location: locate(p) });

  const changesetOf = (texts: ReadonlyMap<string, string>, description: string): Changeset => ({
    description,
    operations: [...texts]
      .filter(([file, text]) => project.read(file) !== text)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([file, text]) => difference(project.relative(file), project.read(file), text)),
  });

  /** Runs `work` as if the texts had been written. */
  function during<T>(texts: ReadonlyMap<string, string>, work: () => T): T {
    const changeset = changesetOf(texts, "in memory");
    return changeset.operations.length === 0 ? work() : project.withChangeset(changeset, work);
  }

  // ---- candidates for one problem ----

  function labelOf(fix: ts.CodeFixAction, p: Problem): string {
    const from = fix.fixName === IMPORT ? /["']([^"']+)["']\s*$/.exec(fix.description)?.[1] : undefined;
    const name = sourceOf(p.file)!.text.slice(p.start, p.start + p.length);
    return from && /^[\w$]+$/.test(name) ? `Import ${name} from "${from}"` : fix.description.replace(/\s+/g, " ");
  }

  function acceptable(fix: ts.CodeFixAction, p: Problem): boolean {
    if (!CLEAR.has(fix.fixName) && !DECISIONS.has(fix.fixName)) return false;
    if (fix.commands?.length || fix.changes.some((c) => c.isNewFile || !project.projectFiles.has(posixPath(c.fileName)))) return false;
    const added = fix.changes.flatMap((c) => c.textChanges.map((t) => t.newText)).join("\n");
    // `any` only silences the compiler.
    if (/(?:[:|<,]\s*any\b)|\[x: string\]/.test(added) && DECISIONS.has(fix.fixName)) return false;
    if (fix.fixName !== "unusedIdentifier") return true;
    // Unused imports can go; unused code may be unfinished work.
    const node = tokenAt(sourceOf(p.file)!, p.start);
    return !!ts.findAncestor(node, ts.isImportDeclaration) && added.trim() === "";
  }

  /** `await` for a promise used where its value is needed, which the compiler does not offer itself. */
  function missingAwait(p: Problem): Candidate | undefined {
    if (p.code !== 2322 && p.code !== 2345) return undefined;
    const sf = sourceOf(p.file)!;
    const node = tokenAt(sf, p.start);
    const parent = node.parent;
    let value: ts.Node | undefined;
    if ((ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) && parent.name === node) value = parent.initializer;
    else {
      const assignment = ts.findAncestor(node, (n) => ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && n.getStart() === p.start) as ts.BinaryExpression | undefined;
      value = assignment && assignment.left.getEnd() === p.start + p.length ? assignment.right : ts.findAncestor(node, (n) => ts.isExpression(n) && n.getStart() === p.start && n.getEnd() === p.start + p.length);
    }
    if (!value || !ts.isExpression(value) || ts.isAwaitExpression(value)) return undefined;
    const type = project.program().getTypeChecker().getTypeAtLocation(value);
    if (type.getSymbol()?.name !== "Promise") return undefined;
    const owner = ts.findAncestor(value.parent, ts.isFunctionLike);
    if (owner ? !(ts.getCombinedModifierFlags(owner as ts.Declaration) & ts.ModifierFlags.Async) : !ts.isExternalModule(sf)) return undefined;
    const bare = ts.isCallExpression(value) || ts.isIdentifier(value) || ts.isPropertyAccessExpression(value);
    const edits = bare
      ? [{ span: { start: value.getStart(), length: 0 }, newText: "await " }]
      : [{ span: { start: value.getStart(), length: 0 }, newText: "await (" }, { span: { start: value.getEnd(), length: 0 }, newText: ")" }];
    return { name: "addMissingAwait", label: "Add 'await'", texts: new Map([[p.file, applyEdits(sf.text, edits)]]) };
  }

  type Counts = ReadonlyMap<string, number>;
  /** How often each error occurs in a file. Hidden errors count only when they are the one to fix. */
  function countIn(file: string, always: ReadonlySet<string>): Counts {
    const counts = new Map<string, number>();
    for (const p of problemsIn(file)) {
      const key = keyOf(p);
      if (always.has(key) || isShown(p)) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }

  interface Attempt {
    readonly p: Problem;
    readonly error: DiagnosticInfo;
    readonly found: readonly Candidate[];
  }

  /** The fixes that exist for each problem, untested, and the errors before any of them. */
  function plan(problems: readonly Problem[], kinds: FixRequest["kinds"], onlyClear: boolean) {
    const attempts: Attempt[] = problems.map((p) => ({ p, error: describe(p), found: proposed(p, kinds, onlyClear) }));
    const always = new Set(problems.map(keyOf));
    const before = new Map<string, Counts>();
    for (const { p, found } of attempts) {
      for (const file of found.length === 0 ? [] : [p.file, ...found.flatMap((c) => [...c.texts.keys()])]) if (!before.has(file)) before.set(file, countIn(file, always));
    }
    /** The proposed fixes that hold up. Every test analyses the code again, so nothing else may in between. */
    const holding = ({ p, found }: Attempt): Candidate[] => found.filter((c) => {
      const files = new Set([p.file, ...c.texts.keys()]);
      const after = during(c.texts, () => new Map([...files].map((file) => [file, countIn(file, always)])));
      const key = keyOf(p);
      if ((after.get(p.file)!.get(key) ?? 0) >= (before.get(p.file)!.get(key) ?? 0)) return false;
      // An import can bring to light what the unknown name was hiding, and a new field can need a
      // starting value: the fix is still right, and the preview shows what is left.
      return MAY_REVEAL.has(c.name) || ![...after].some(([file, counts]) => [...counts].some(([k, n]) => n > (before.get(file)!.get(k) ?? 0)));
    });
    return { attempts, holding };
  }

  function proposed(p: Problem, kinds: FixRequest["kinds"], onlyClear: boolean): Candidate[] {
    if (SETUP.has(p.code)) return [];
    const style = styleOf(p.file);
    let found: Candidate[] = [];
    for (const fix of project.service.getCodeFixesAtPosition(p.file, p.start, p.start + p.length, [p.code], style.format, style.preferences)) {
      if (!acceptable(fix, p) || (onlyClear && !CLEAR.has(fix.fixName))) continue;
      const texts = new Map(fix.changes.map((c) => [posixPath(c.fileName), applyEdits(project.read(posixPath(c.fileName)) ?? "", c.textChanges)]));
      found.push({ name: fix.fixName, label: labelOf(fix, p), texts });
    }
    // Declaring a new function makes no sense when the name already exists.
    if (found.some((c) => c.name === IMPORT || c.name === SPELLING)) found = found.filter((c) => c.name !== "fixMissingFunctionDeclaration");
    const own = found.some((c) => c.name === "addMissingAwait") ? undefined : missingAwait(p);
    if (own) found.push(own);
    const wanted = kinds === "imports" ? IMPORT : kinds === "spelling" ? SPELLING : undefined;
    const labels = new Set<string>();
    return found.filter((c) => (!wanted || c.name === wanted) && !labels.has(c.label) && labels.add(c.label)).slice(0, MAX_OPTIONS);
  }

  function warningsFor(used: readonly Candidate[], added: string): string[] {
    const has = (name: string) => used.some((c) => c.name === name);
    return [
      ...(/not implemented/i.test(added) ? ["New method and function bodies are placeholders: they throw an error until you write them."] : []),
      ...(has("fixMissingProperties") ? ["The new properties have empty starting values: check them."] : []),
      ...(has("fixAwaitInSyncFunction") || has("addMissingAsync") ? ["The function now returns a Promise: code that uses its result has to await it."] : []),
      ...(has(SPELLING) ? ["The new spelling is the closest name the compiler found: check that it is the one you meant."] : []),
    ];
  }

  const finish = (texts: ReadonlyMap<string, string>, fixed: { error: DiagnosticInfo; how: string }[], used: readonly Candidate[], left: readonly Location[], extra: readonly string[] = []): FixResult => {
    const count = (text: string) => text.match(/not implemented/gi)?.length ?? 0;
    const added = [...texts].some(([file, text]) => count(text) > count(project.read(file) ?? "")) ? "not implemented" : "";
    return { ok: true, changeset: changesetOf(texts, fixed.length === 1 ? fixed[0]!.how : `Fix ${fixed.length} problems`), fixed, left, warnings: [...warningsFor(used, added), ...extra] };
  };

  // ---- one error ----

  function fixOne(p: Problem, request: FixRequest): FixResult {
    const { attempts, holding } = plan([p], request.kinds, false);
    const { error } = attempts[0]!;
    const found = holding(attempts[0]!);
    const chosen = request.choice ? found.find((c) => c.label === request.choice) : found.length === 1 ? found[0] : undefined;
    if (chosen) return finish(chosen.texts, [{ error, how: chosen.label }], [chosen], []);
    return found.length > 0 ? { ok: false, error, options: found.map((c) => c.label) } : { ok: false, error };
  }

  /** The error a cursor position means: the one it is in, else the first on its line that can be fixed. */
  function at(file: string, request: FixRequest): FixResult {
    const sf = sourceOf(file);
    const all = problemsIn(file);
    const shown = all.filter(isShown);
    const lineOf = (position: number) => sf!.getLineAndCharacterOfPosition(position).line + 1;
    const line = request.line;
    if (sf && line !== undefined) {
      const isHere = (p: Problem) => lineOf(p.start) === line;
      const starts = sf.getLineStarts();
      const cursor = request.column === undefined || line > starts.length ? -1 : starts[line - 1]! + request.column - 1;
      const covers = (p: Problem) => cursor >= p.start && cursor <= p.start + p.length;
      const order = (list: Problem[]) => [...list.filter((p) => isHere(p) && covers(p)), ...list.filter((p) => isHere(p) && !covers(p))];
      const here = order(shown);
      // Without type checking, an unknown name is only worth mentioning when it can be fixed.
      const hidden = order(all.filter((p) => !isShown(p) && NAME_ERRORS.has(p.code)));
      const results = [...here, ...hidden].map((p) => () => fixOne(p, request));
      let first: FixResult | undefined;
      for (const [i, run] of results.entries()) {
        const result = run();
        if (result.ok || "options" in result) return result;
        if (i < here.length) first ??= result;
      }
      if (first) return first;
    }
    const wanted = request.kinds ? shown.filter((p) => proposed(p, request.kinds, true).length > 0) : shown;
    if (wanted.length === 1 && request.where === "here") return fixOne(wanted[0]!, request);
    const name = project.relative(file);
    const what = request.kinds === "imports" ? "missing imports KODA can add" : request.kinds === "spelling" ? "misspelled names" : "problems";
    if (wanted.length === 0) return { ok: false, reason: `The compiler reports no ${what} in ${name}. KODA fixes compiler errors; it can't tell whether the logic is right.` };
    return {
      ok: false,
      reason: `There is no error ${line === undefined ? "at the cursor" : `on line ${line}`}. ${name} has ${wanted.length} elsewhere: click one and ask again, or ask "fix all errors in this file".`,
      places: wanted.slice(0, MAX_PLACES).map(locate),
    };
  }

  // ---- many errors ----

  function fixMany(files: readonly string[], request: FixRequest, where: string, within?: () => Declared | undefined): FixResult {
    const inScope = (p: Problem) => {
      if (!within) return true;
      const node = within()?.node;
      return !!node && posixPath(node.getSourceFile().fileName) === p.file && p.start >= node.getStart() && p.start < node.getEnd();
    };
    const wantsHidden = (p: Problem) => request.kinds === "imports" && NAME_ERRORS.has(p.code);
    const texts = new Map<string, string>();
    const fixed: { error: DiagnosticInfo; how: string }[] = [];
    const used: Candidate[] = [];
    const left: Location[] = [];
    let first: Problem | undefined;
    let setupProblems = 0;
    let stopped = false;
    let examined = 0;

    for (const file of files) {
      const skipped = new Set<string>();
      // Reported with the lines the user sees now, before imports are added above them.
      const original = problemsIn(file).filter(inScope).map((p) => ({ key: keyOf(p), error: describe(p), done: false }));
      const lines = sourceOf(file)?.text.split(/\r?\n/).map((line) => line.trim()) ?? [];
      const asSeen = (at: Location): Location => {
        const line = lines.indexOf(at.preview ?? "") + 1;
        return line > 0 && lines.lastIndexOf(at.preview ?? "") === line - 1 ? { ...at, line } : at;
      };
      for (;;) {
        // Each step sees the project as the fixes before it left it.
        const step = during(texts, () => {
          const open = problemsIn(file).filter((p) => (isShown(p) || wantsHidden(p)) && inScope(p));
          const rest = { open: open.filter(isShown).map((p) => ({ key: keyOf(p), location: locate(p), setup: SETUP.has(p.code) })) };
          const next: Problem[] = [];
          for (const p of open) {
            // Implicit `any` has no fix with one obvious meaning, and setup problems have none at all.
            if (SETUP.has(p.code) || (p.code >= 7000 && p.code < 8000) || skipped.has(skipKey(p, locate(p)))) continue;
            if (fixed.length >= MAX_FIXES || examined >= MAX_EXAMINED) {
              stopped = true;
              break;
            }
            examined++;
            next.push(p);
          }
          const { attempts, holding } = plan(next, request.kinds, true);
          for (const [i, attempt] of attempts.entries()) {
            const options = holding(attempt);
            if (options.length === 1) {
              examined -= attempts.length - i - 1;
              return { key: keyOf(attempt.p), chosen: options[0]!, error: attempt.error };
            }
            skipped.add(skipKey(attempt.p, attempt.error.location));
          }
          return rest;
        });
        if ("open" in step) {
          if (!request.kinds) {
            for (const { key, location, setup } of step.open!) {
              if (setup) setupProblems++;
              const source = original.find((o) => !o.done && o.key === key);
              if (source) source.done = true;
              if (!setup) left.push(source?.error.location ?? asSeen(location));
            }
          }
          break;
        }
        const { key, error, chosen } = step;
        const source = original.find((o) => !o.done && o.key === key && o.error.location.preview === error.location.preview) ?? original.find((o) => !o.done && o.key === key);
        if (source) source.done = true;
        for (const [path, text] of chosen.texts) texts.set(path, text);
        fixed.push({ error: source?.error ?? { ...error, location: asSeen(error.location) }, how: chosen.label });
        used.push(chosen);
      }
      if (!first) first = problemsIn(file).find((p) => isShown(p) && !SETUP.has(p.code) && inScope(p));
    }
    const setup = setupProblems > 0 ? [`${setupProblems} more ${setupProblems === 1 ? "problem is" : "problems are"} about settings or missing packages, not code.`] : [];

    if (fixed.length > 0) return finish(texts, fixed, used, left, [...(stopped ? ["There was more than KODA fixes in one go. Apply this and ask again for the rest."] : []), ...setup]);
    if (request.kinds) return { ok: false, reason: `KODA found no ${request.kinds === "imports" ? "missing imports it can add" : "misspelled names it can correct"} in ${where}.` };
    if (left.length === 0 && setup.length > 0) return { ok: false, reason: `KODA found no code to fix in ${where}. ${setupProblems} ${setupProblems === 1 ? "problem is" : "problems are"} about settings or missing packages, such as tsconfig.json or an install that hasn't run.` };
    if (left.length === 0) return { ok: false, reason: `The compiler reports no problems in ${where}. KODA fixes compiler errors; it can't tell whether the logic is right.` };
    // A lone problem gets the same answer as "fix this error": a choice, or advice.
    if (left.length === 1 && first) return fixOne(first, request);
    return { ok: false, reason: `None of the ${left.length} problems in ${where} has a single clear fix. Click one and ask "fix this error" to see what is possible.`, places: left.slice(0, MAX_PLACES) };
  }

  return (request) => {
    styles.clear();
    const file = request.file ? posix.join(project.root, request.file) : undefined;
    if (request.where === "project") return fixMany([...project.projectFiles].filter((f) => !project.leftOut(f)).sort(), request, "this project");
    if (request.where === "symbol") {
      const name = request.symbol!;
      const d = project.declared().get(name);
      if (!d) return { ok: false, reason: `I couldn't find ${name} in this project.` };
      return fixMany([posix.join(project.root, d.file)], request, name, () => project.declared().get(name));
    }
    if (!file) return { ok: false, reason: 'Open the file with the error first, or ask "fix all errors in the project".' };
    if (!project.projectFiles.has(file)) return { ok: false, reason: `${request.file} is not among the files KODA analyses.` };
    return request.where === "file" ? fixMany([file], request, request.file!) : at(file, request);
  };
}

function tokenAt(sf: ts.SourceFile, position: number): ts.Node {
  let node: ts.Node = sf;
  for (;;) {
    const child: ts.Node | undefined = node.getChildren(sf).find((c) => c.getStart(sf) <= position && position < c.getEnd());
    if (!child) return node;
    node = child;
  }
}
