import { createInterpreter, DEFAULT_PIPELINE, type EditorContext, type Interpreter } from "@koda/core";
import * as vscode from "vscode";
import { runBackgroundInit } from "./background/init.js";
import { PerfMarks, type PerfSnapshot } from "./perf.js";
import type { HostMessage } from "./sidebar/protocol.js";
import { SidebarProvider } from "./sidebar/provider.js";
import { toView } from "./sidebar/view.js";

declare global {
  // Set by the esbuild banner/footer: the first and last statements of the bundle.
  var __kodaModuleStart: number | undefined;
  var __kodaModuleEnd: number | undefined;
}

/** Exported for integration and performance tests. */
export interface KodaApi {
  perf(): PerfSnapshot;
  /** True once background initialization has built the interpreter. */
  isReady(): boolean;
}

/**
 * Registrations only (ADR 0006): no file system access, no analysis, no background work.
 * Background initialization (building the interpreter) starts after the sidebar reports ready.
 */
export function activate(context: vscode.ExtensionContext): KodaApi {
  const perf = new PerfMarks();
  if (globalThis.__kodaModuleStart !== undefined) perf.mark("moduleStart", globalThis.__kodaModuleStart);
  if (globalThis.__kodaModuleEnd !== undefined) perf.mark("moduleEnd", globalThis.__kodaModuleEnd);
  perf.mark("activateStart");

  const log = vscode.window.createOutputChannel("Koda", { log: true });
  const cancellation = new vscode.CancellationTokenSource();
  let initStarted = false;
  let interpreter: Interpreter | undefined;

  const sidebar: SidebarProvider = new SidebarProvider(context.extensionUri, {
    log,
    onResolve: () => perf.mark("sidebarResolveStart"),
    onReady: () => {
      perf.mark("sidebarReady");
      if (initStarted) return;
      initStarted = true;
      perf.mark("initStart");
      // Phase 1 has no project model: the interpreter runs without a project vocabulary.
      void runBackgroundInit(cancellation.token, (status) => sidebar.setStatus(status), () => createInterpreter({ config: DEFAULT_PIPELINE })).then(
        (result) => {
          perf.mark("initEnd");
          if (result.outcome === "completed") interpreter = result.value;
          log.info(`Background initialization ${result.outcome}. ${formatPerf(perf.snapshot())}`);
        },
        (error: unknown) => {
          sidebar.setStatus("Initialization failed — see Koda: Show Log");
          log.error(`Background initialization failed: ${String(error)}`);
        },
      );
    },
    onInstruction: (text): HostMessage => {
      if (!interpreter) return { type: "reply", text: "Koda is still starting up. Try again in a moment." };
      const result = interpreter.interpret(text, editorContext());
      log.info(`Interpreted (${text.length} chars): ${result.decision.disposition}, confidence ${result.confidence}`);
      for (const line of result.trace) log.trace(line);
      return { type: "interpretation", view: toView(result) };
    },
  });

  context.subscriptions.push(
    log,
    cancellation,
    { dispose: () => cancellation.cancel() },
    vscode.window.registerWebviewViewProvider(SidebarProvider.viewId, sidebar),
    vscode.commands.registerCommand("koda.focusSidebar", () =>
      vscode.commands.executeCommand(`${SidebarProvider.viewId}.focus`),
    ),
    vscode.commands.registerCommand("koda.showLog", () => log.show()),
  );

  perf.mark("activateEnd");
  log.info(`Activated. ${formatPerf(perf.snapshot())}`);
  return { perf: () => perf.snapshot(), isReady: () => interpreter !== undefined };
}

export function deactivate(): void {
  // Disposables registered in activate() cancel background work.
}

/** The selection (or the word under the cursor) and the file of the active editor. */
function editorContext(): EditorContext {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return {};
  const range = editor.selection.isEmpty ? editor.document.getWordRangeAtPosition(editor.selection.active) : editor.selection;
  const selection = range ? editor.document.getText(range).trim().slice(0, 200) : "";
  return { ...(selection ? { selection } : {}), file: vscode.workspace.asRelativePath(editor.document.uri) };
}

function formatPerf(s: PerfSnapshot): string {
  const f = (v: number | null) => (v === null ? "n/a" : `${v.toFixed(2)} ms`);
  return `module eval ${f(s.moduleEvalMs)}, host gap ${f(s.hostGapMs)}, activate ${f(s.activateMs)}, sidebar ready ${f(s.sidebarReadyMs)}, background init ${f(s.backgroundInitMs)}`;
}
