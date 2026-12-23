/**
 * Analysis worker (ADR 0010): owns the TypeScript project model, the interpreter and the read-only
 * executor. Runs in a worker thread so indexing never blocks the editor.
 */
import { posix } from "node:path";
import { parentPort } from "node:worker_threads";
import { createCatalogRegistry, createInterpreter, DEFAULT_PIPELINE, executeReadOnly, prepareRequests, proposeChange, proposeSequence, type Interpretation, type Interpreter } from "@koda/core";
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
