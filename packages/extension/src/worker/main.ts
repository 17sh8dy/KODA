/**
 * Analysis worker (ADR 0010): owns the TypeScript project model, the interpreter and the read-only
 * executor. Runs in a worker thread so indexing never blocks the editor.
 */
import { posix } from "node:path";
import { parentPort } from "node:worker_threads";
import { createCatalogRegistry, createInterpreter, DEFAULT_PIPELINE, executeReadOnly, proposeChange, type Interpreter } from "@koda/core";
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
      const interpretation = interpreter.interpret(request.text, { ...(selection ? { selection } : {}), ...(file ? { file } : {}) });
      const results = project ? executeReadOnly(interpretation, project, file ? { file, line: cursor!.line, column: cursor!.column } : {}) : [];
      const proposal = project ? proposeChange(interpretation, project, isWrite) : undefined;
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
