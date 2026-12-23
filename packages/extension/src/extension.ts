import * as vscode from "vscode";
import type { Snippet } from "@koda/core";
import { AnalysisClient } from "./analysis-client.js";
import { runBackgroundInit } from "./background/init.js";
import { unsavedSources } from "./changes/apply.js";
import { ChangeController } from "./changes/controller.js";
import { PerfMarks, type PerfSnapshot } from "./perf.js";
import type { HostMessage } from "./sidebar/protocol.js";
import { SidebarProvider } from "./sidebar/provider.js";
import { SnippetStore } from "./snippets.js";
import type { CursorInfo } from "./worker/protocol.js";

declare global {
  // Set by the esbuild banner/footer: the first and last statements of the bundle.
  var __kodaModuleStart: number | undefined;
  var __kodaModuleEnd: number | undefined;
}

/** Exported for integration and performance tests. */
export interface KodaApi {
  perf(): PerfSnapshot;
  /** True once background initialization has started the worker and indexed the workspace. */
  isReady(): boolean;
  /** Interprets (and, if read-only, answers) an instruction as the sidebar would. */
  ask(text: string): Promise<HostMessage>;
}

/**
 * Registrations only (ADR 0006): no file system access, no analysis, no background work.
 * Background initialization starts the analysis worker (ADR 0010) after the sidebar is ready.
 */
export function activate(context: vscode.ExtensionContext): KodaApi {
  const perf = new PerfMarks();
  if (globalThis.__kodaModuleStart !== undefined) perf.mark("moduleStart", globalThis.__kodaModuleStart);
  if (globalThis.__kodaModuleEnd !== undefined) perf.mark("moduleEnd", globalThis.__kodaModuleEnd);
  perf.mark("activateStart");

  const log = vscode.window.createOutputChannel("KODA", { log: true });
  const cancellation = new vscode.CancellationTokenSource();
  let initStarted = false;
  let client: AnalysisClient | undefined;
  let ready = false;
  const workspaceFolder = () => vscode.workspace.workspaceFolders?.[0];

  /** The last real file worked in: a diff, the output panel or an empty editor area may be in front now. */
  const snippets = new SnippetStore(context.globalStorageUri.fsPath);
  let lastEditor = realEditor(vscode.window.activeTextEditor);

  /** Starts (or restarts) the analysis worker and indexes the first workspace folder. */
  async function startAnalysis() {
    client?.dispose();
    client = new AnalysisClient(context.asAbsolutePath("dist/worker.cjs"), (status) => sidebar.setStatus(status));
    const folder = workspaceFolder();
    return client.init(folder ? { root: folder.uri.fsPath } : {});
  }

  const describe = (files: number, symbols: number, indexMs: number) =>
    files > 0 ? `Ready — ${files} files, ${symbols} symbols (indexed in ${indexMs} ms)` : "Ready — no TypeScript or JavaScript files found";

  async function restart(): Promise<void> {
    if (!initStarted) return;
    ready = false;
    let mine: AnalysisClient | undefined;
    try {
      const started = startAnalysis();
      mine = client;
      const { files, symbols, indexMs } = await started;
      if (client !== mine) return; // replaced by a newer restart
      ready = true;
      sidebar.setStatus(describe(files, symbols, indexMs));
    } catch (error) {
      if (client !== mine) return;
      sidebar.setStatus("Analysis failed — see KODA: Show Log");
      log.error(`Analysis restart failed: ${String(error)}`);
    }
  }

  async function ask(text: string): Promise<HostMessage> {
    if (client?.dead) await restart();
    if (!client || !ready) return { type: "reply", text: "KODA is still starting up. Try again in a moment." };
    let saved: Snippet[] = [];
    let damaged: string | undefined;
    try {
      saved = await snippets.all();
    } catch (error) {
      damaged = error instanceof Error ? error.message : String(error);
      log.error(damaged);
    }
    const result = await client.interpret({ text, snippets: saved, ...cursorInfo(lastEditor) });
    if (damaged && /\bsnippets?\b/i.test(text)) return { type: "reply", text: damaged };
    log.info(`Interpreted (${text.length} chars): ${result.view.disposition}`);
    const answer = { type: "interpretation" as const, view: result.view, results: result.results };
    if (!result.proposal) return answer;
    const folder = workspaceFolder();
    const unsaved = folder && !result.anyFiles ? unsavedSources(folder.uri) : [];
    if (unsaved.length > 0) return { type: "reply", text: `Save your files first, then ask again: ${unsaved.join(", ")}` };
    if (result.store) await ("save" in result.store ? snippets.save(result.store.save) : snippets.delete(result.store.delete));
    return { ...answer, proposal: changes.offer(result.proposal) };
  }

  const changes: ChangeController = new ChangeController(
    context.workspaceState,
    () => workspaceFolder()?.uri,
    (status) => sidebar.post({ type: "proposalStatus", ...status }),
    async (files) => {
      if (client && ready) await client.filesChanged({ files });
    },
  );
  const failed = (error: unknown) => {
    log.error(String(error));
    void vscode.window.showErrorMessage("KODA: that didn't work — see KODA: Show Log.");
  };

  const sidebar: SidebarProvider = new SidebarProvider(context.extensionUri, {
    log,
    onResolve: () => perf.mark("sidebarResolveStart"),
    onReady: () => {
      perf.mark("sidebarReady");
      if (initStarted) return;
      initStarted = true;
      perf.mark("initStart");
      void runBackgroundInit(cancellation.token, (status) => sidebar.setStatus(status), startAnalysis).then(
        (result) => {
          perf.mark("initEnd");
          if (result.outcome === "completed") {
            ready = true;
            const { files, symbols, indexMs } = result.value;
            sidebar.setStatus(describe(files, symbols, indexMs));
          }
          log.info(`Background initialization ${result.outcome}. ${formatPerf(perf.snapshot())}`);
        },
        (error: unknown) => {
          sidebar.setStatus("Initialization failed — see KODA: Show Log");
          log.error(`Background initialization failed: ${String(error)}`);
        },
      );
    },
    onInstruction: ask,
    onApprove: (id) => void changes.approve(id).catch(failed),
    onReject: (id) => changes.reject(id),
    onUndo: (id) => void changes.undo(id).catch(failed),
    onDiff: (id, file) => void changes.diff(id, file).catch(failed),
    onOpen: (file, line, column) => {
      const folder = workspaceFolder();
      if (!folder) return;
      const position = new vscode.Position(line - 1, column - 1);
      void vscode.window.showTextDocument(vscode.Uri.joinPath(folder.uri, file), { selection: new vscode.Range(position, position) });
    },
  });

  // Keep the index current: changed, created and deleted files are re-analysed in the worker.
  const changed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const queue = (uri: vscode.Uri) => {
    changed.add(uri.fsPath);
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const files = [...changed];
      changed.clear();
      if (client && ready) void client.filesChanged({ files }).catch((e: unknown) => log.error(`Update failed: ${String(e)}`));
    }, 300);
  };
  const watcher = vscode.workspace.createFileSystemWatcher("**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}");
  // A changed tsconfig, jsconfig or folder changes which files belong to the project.
  const config = vscode.workspace.createFileSystemWatcher("**/{tsconfig,jsconfig}*.json");
  let reindexTimer: ReturnType<typeof setTimeout> | undefined;
  const reindex = () => {
    if (reindexTimer) clearTimeout(reindexTimer);
    reindexTimer = setTimeout(() => void restart(), 500);
  };

  context.subscriptions.push(
    log,
    cancellation,
    { dispose: () => cancellation.cancel() },
    watcher,
    watcher.onDidChange(queue),
    watcher.onDidCreate(queue),
    watcher.onDidDelete(queue),
    config,
    config.onDidChange(reindex),
    config.onDidCreate(reindex),
    config.onDidDelete(reindex),
    vscode.workspace.onDidChangeWorkspaceFolders(reindex),
    { dispose: () => client?.dispose() },
    vscode.window.onDidChangeActiveTextEditor((editor) => (lastEditor = realEditor(editor) ?? lastEditor)),
    changes.register(),
    vscode.window.registerWebviewViewProvider(SidebarProvider.viewId, sidebar, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand("koda.undoLastChange", () => changes.undo().catch(failed)),
    vscode.commands.registerCommand("koda.restartAnalysis", reindex),
    vscode.commands.registerCommand("koda.focusSidebar", () => vscode.commands.executeCommand(`${SidebarProvider.viewId}.focus`)),
    vscode.commands.registerCommand("koda.showLog", () => log.show()),
  );

  perf.mark("activateEnd");
  log.info(`Activated. ${formatPerf(perf.snapshot())}`);
  return { perf: () => perf.snapshot(), isReady: () => ready, ask };
}

export function deactivate(): void {
  // Disposables registered in activate() cancel background work and stop the worker.
}

const realEditor = (editor: vscode.TextEditor | undefined) => (editor?.document.uri.scheme === "file" ? editor : undefined);

/** The file and cursor (1-based) being worked in, plus the selected text if any. */
function cursorInfo(last: vscode.TextEditor | undefined): { cursor?: CursorInfo } {
  const editor = realEditor(vscode.window.activeTextEditor) ?? (last?.document.isClosed ? undefined : last);
  if (!editor) return {};
  const active = editor.selection.active;
  const selectedText = editor.selection.isEmpty ? undefined : editor.document.getText(editor.selection).trim().slice(0, 200);
  return {
    cursor: { file: editor.document.uri.fsPath, line: active.line + 1, column: active.character + 1, ...(selectedText ? { selectedText, selection: selectionOf(editor) } : {}) },
  };
}

function selectionOf(editor: vscode.TextEditor): NonNullable<CursorInfo["selection"]> {
  const at = (p: vscode.Position) => ({ line: p.line + 1, column: p.character + 1 });
  return { start: at(editor.selection.start), end: at(editor.selection.end), text: editor.document.getText(editor.selection) };
}

function formatPerf(s: PerfSnapshot): string {
  const f = (v: number | null) => (v === null ? "n/a" : `${v.toFixed(2)} ms`);
  return `module eval ${f(s.moduleEvalMs)}, host gap ${f(s.hostGapMs)}, activate ${f(s.activateMs)}, sidebar ready ${f(s.sidebarReadyMs)}, background init ${f(s.backgroundInitMs)}`;
}
