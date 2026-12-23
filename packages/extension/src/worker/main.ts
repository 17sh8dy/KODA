/**
 * Analysis worker (ADR 0010): owns the TypeScript project model, the interpreter and the read-only
 * executor. Runs in a worker thread so indexing never blocks the editor.
 */
import { posix } from "node:path";
import { parentPort } from "node:worker_threads";
import { createCatalogRegistry, createInterpreter, DEFAULT_PIPELINE, executeReadOnly, prepareRequests, proposeChange, proposeProduced, proposeSequence, readSnippetRequest, snippetNameProblem, type Interpretation, type Interpreter, type ModifiableProject, type ProposalOption, type SnippetRequest } from "@koda/core";
import { createTsProject, type TsProject } from "@koda/lang-ts";
import { toResultViews, toView } from "../sidebar/view.js";
import type { InitResult, InterpretResult, WorkerMessage, WorkerRequest } from "./protocol.js";

const port = parentPort;
if (!port) throw new Error("worker.cjs must run in a worker thread");

let project: TsProject | undefined;
let interpreter: Interpreter = createInterpreter({ config: DEFAULT_PIPELINE });
let vocabularyKey = "";
const registry = createCatalogRegistry();
const isWrite = (operation: string) => registry.get(operation)?.effect === "write";

const send = (message: WorkerMessage) => port.postMessage(message);
const toPosix = (p: string) => p.replace(/\\/g, "/");

function refreshInterpreter(): void {
  if (!project) return;
  const vocabulary = project.vocabulary();
  const key = JSON.stringify(vocabulary.symbols);
  if (key === vocabularyKey) return;
  vocabularyKey = key;
  interpreter = createInterpreter({ config: DEFAULT_PIPELINE, vocabulary });
}

/** One interpretation to show for a request that was read as several. */
function merge(text: string, parts: readonly Interpretation[]): Interpretation {
  const [first] = parts;
  return {
    ...first!,
    text,
    steps: parts.flatMap((p) => p.steps).map((s, i) => ({ ...s, id: `s${i + 1}` })),
    corrections: parts.flatMap((p) => p.corrections),
    confidence: Math.min(...parts.map((p) => p.confidence)),
    margin: Math.min(...parts.map((p) => p.margin)),
  };
}

type Interpret = Extract<WorkerRequest, { type: "interpret" }>;

/** Answers a request about the user's own snippets. */
function answerSnippet(asked: SnippetRequest, request: Interpret, model: ModifiableProject, file: string | undefined, atCursor: string | undefined): InterpretResult {
  const { snippets = [], cursor } = request;
  const { action, ...details } = asked;
  const view = {
    text: request.text, disposition: "execute", headline: "", choices: [], retries: [], corrections: [], note: "Snippets are stored on this computer only.", confidence: "exact wording",
    steps: [{ operation: `${action} snippet${action === "list" ? "s" : ""}`, slots: Object.entries(details).map(([name, value]) => `${name}: ${String(value)}`) }],
  };
  const say = (title: string, reason: string, options: readonly ProposalOption[] = []) => ({ view, results: [], proposal: { ok: false as const, title, reason, blockers: [], options } });
  const choices = snippets.map((s) => ({ label: s.name, request: `add snippet ${s.name}` }));
  const find = (name: string) => snippets.find((s) => s.name.toLowerCase() === name.toLowerCase());
  const missing = (name: string) => ({ ...say(`No snippet called "${name}"`, snippets.length > 0 ? "These are your snippets:" : 'You have no snippets yet. Select some code and ask "save this as a snippet called enemy".', choices), anyFiles: true });

  if (asked.action === "list") {
    return { ...say(snippets.length > 0 ? `Your ${snippets.length === 1 ? "snippet" : `${snippets.length} snippets`}` : "No snippets yet", snippets.length > 0 ? "Click one to add it. You see a preview first." : 'Select some code and ask "save this as a snippet called enemy".', choices), anyFiles: true };
  }
  if (asked.action === "delete") {
    const found = find(asked.name);
    return found ? { ...say(`Deleted the snippet "${found.name}"`, "Code you already added with it stays as it is."), anyFiles: true, store: { delete: found.name } } : missing(asked.name);
  }
  if (asked.action === "add") {
    const found = find(asked.name);
    if (!found) return missing(asked.name);
    const place = { ...(file ? { currentFile: file } : {}), ...(file && cursor ? { cursor: { line: cursor.line, column: cursor.column } } : {}) };
    return { view, results: [], proposal: proposeProduced(model.addSnippet(found, { ...asked, ...place }), model, `Can't add "${found.name}"`) };
  }

  if (!asked.name) return say("What should it be called?", 'Add a name, e.g. "save this as a snippet called enemy".');
  const problem = snippetNameProblem(asked.name);
  if (problem) return say("Pick another name", problem);
  const existing = find(asked.name);
  if (existing && !asked.replace) return say(`You already have a snippet called "${existing.name}"`, "Replace it, or pick another name.", [{ label: `Replace "${existing.name}"`, request: `replace snippet ${existing.name} with ${asked.symbol ?? "this"}` }]);
  const symbol = asked.symbol ?? (cursor?.selection ? undefined : atCursor);
  const saved = model.saveSnippet({ name: existing?.name ?? asked.name, ...(symbol ? { symbol } : {}), ...(file ? { file } : {}), ...(cursor?.selection ? { selection: cursor.selection } : {}) });
  if (!saved.ok) return say("Can't save this", saved.reason);
  const { snippet, needs } = saved;
  const lines = snippet.code.split("\n").length;
  const reason = [
    `${lines} line${lines === 1 ? "" : "s"}${snippet.main ? `, starting with ${snippet.main}` : ""}. Ask "add ${snippet.name}" in any project${snippet.main ? `, or "add ${snippet.name} called …" to give it another name` : ""}.`,
    ...(needs.length > 0 ? [`⚠ It uses code that is not part of it: ${needs.slice(0, 8).join(", ")}${needs.length > 8 ? ", …" : ""}. Other projects need that too.`] : []),
  ].join("\n");
  return { ...say(`Saved the snippet "${snippet.name}"`, reason), store: { save: snippet } };
}

function handle(request: WorkerRequest): unknown {
  switch (request.type) {
    case "init": {
      const start = performance.now();
      if (request.root) {
        send({ type: "status", text: "Indexing project…" });
        project = createTsProject(request.root);
        refreshInterpreter();
      }
      const result: InitResult = {
        files: project?.files().length ?? 0,
        symbols: project?.vocabulary().symbols.length ?? 0,
        indexMs: Math.round(performance.now() - start),
      };
      return result;
    }
    case "filesChanged": {
      if (!project) return { updated: 0 };
      for (const file of request.files) project.updateFile(file);
      refreshInterpreter();
      return { updated: request.files.length };
    }
    case "interpret": {
      const cursor = request.cursor;
      const file = cursor && project && toPosix(cursor.file).startsWith(project.root + "/") ? posix.relative(project.root, toPosix(cursor.file)) : undefined;
      const atCursor = file && project ? project.symbolAt(file, cursor!.line, cursor!.column) : undefined;
      const selection = atCursor ?? cursor?.selectedText;
      // Exact code in a creation request is read first; the interpreter gets the plain sentence.
      const asked = readSnippetRequest(request.text, (request.snippets ?? []).map((s) => s.name));
      if (asked && project) return answerSnippet(asked, request, project, file, atCursor);
      const requests = prepareRequests(request.text);
      const at = file ? { currentFile: file, cursor: { line: cursor!.line, column: cursor!.column } } : cursor && project ? { outside: { file: toPosix(cursor.file), folder: project.root } } : {};
      const editor = { ...(selection ? { selection } : {}), ...(file ? { file } : {}) };
      if (project && requests.length > 1) {
        const answer = proposeSequence(
          requests,
          (text, vocabulary) => createInterpreter({ config: DEFAULT_PIPELINE, vocabulary }).interpret(text, editor),
          project,
          isWrite,
          at,
        );
        const result: InterpretResult = {
          view: toView(merge(request.text, answer.interpretations), true),
          results: [],
          ...(answer.proposal ? { proposal: answer.proposal } : {}),
        };
        return result;
      }
      const prepared = requests[0]!;
      const read = interpreter.interpret(prepared.text, editor);
      const interpretation = { ...read, text: request.text };
      const results = project ? executeReadOnly(interpretation, project, file ? { file, line: cursor!.line, column: cursor!.column } : {}) : [];
      const proposal = project ? proposeChange(interpretation, project, isWrite, { details: prepared.details, ...(prepared.fix ? { fix: prepared.fix } : {}), ...(prepared.recipe ? { recipe: prepared.recipe } : {}), ...at }) : undefined;
      const result: InterpretResult = {
        view: toView(interpretation, project !== undefined),
        results: toResultViews(results),
        ...(proposal ? { proposal } : {}),
      };
      return result;
    }
  }
}

port.on("message", (request: WorkerRequest) => {
  try {
    send({ id: request.id, ok: true, result: handle(request) });
  } catch (error) {
    send({ id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});
