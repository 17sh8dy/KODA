import * as vscode from "vscode";
import { AnalysisClient } from "./analysis-client.js";
import { runBackgroundInit } from "./background/init.js";
import { PerfMarks, type PerfSnapshot } from "./perf.js";
import type { HostMessage } from "./sidebar/protocol.js";
import { SidebarProvider } from "./sidebar/provider.js";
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

  const log = vscode.window.createOutputChannel("Koda", { log: true });
  const cancellation = new vscode.CancellationTokenSource();
  let initStarted = false;
  let client: AnalysisClient | undefined;
  let ready = false;
  const workspaceFolder = () => vscode.workspace.workspaceFolders?.[0];

  async function ask(text: string): Promise<HostMessage> {
    if (!client || !ready) return { type: "reply", text: "Koda is still starting up. Try again in a moment." };
    const result = await client.interpret({ text, ...cursorInfo() });
    log.info(`Interpreted (${text.length} chars): ${result.view.disposition}`);
    return { type: "interpretation", view: result.view, results: result.results };
  }

  const sidebar: SidebarProvider = new SidebarProvider(context.extensionUri, {
    log,
    onResolve: () => perf.mark("sidebarResolveStart"),
    onReady: () => {
      perf.mark("sidebarReady");
      if (initStarted) return;
      initStarted = true;
      perf.mark("initStart");
      void runBackgroundInit(cancellation.token, (status) => sidebar.setStatus(status), async () => {
        client = new AnalysisClient(context.asAbsolutePath("dist/worker.cjs"), (status) => sidebar.setStatus(status));
        context.subscriptions.push({ dispose: () => client?.dispose() });
        const folder = workspaceFolder();
        return client.init(folder ? { root: folder.uri.fsPath } : {});
      }).then(
        (result) => {
          perf.mark("initEnd");
          if (result.outcome === "completed") {
            ready = true;
            const { files, symbols, indexMs } = result.value;
            sidebar.setStatus(files > 0 ? `Ready — ${files} files, ${symbols} symbols (indexed in ${indexMs} ms)` : "Ready — no TypeScript workspace open");
          }
          log.info(`Background initialization ${result.outcome}. ${formatPerf(perf.snapshot())}`);
        },
        (error: unknown) => {
          sidebar.setStatus("Initialization failed — see Koda: Show Log");
          log.error(`Background initialization failed: ${String(error)}`);
        },
      );
    },
    onInstruction: ask,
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
  const watcher = vscode.workspace.createFileSystemWatcher("**/*.{ts,tsx,mts,cts}");

  context.subscriptions.push(
    log,
    cancellation,
    { dispose: () => cancellation.cancel() },
    watcher,
    watcher.onDidChange(queue),
    watcher.onDidCreate(queue),
    watcher.onDidDelete(queue),
    vscode.window.registerWebviewViewProvider(SidebarProvider.viewId, sidebar),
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

/** The active editor's file and cursor (1-based), plus the selected text if any. */
function cursorInfo(): { cursor?: CursorInfo } {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.uri.scheme !== "file") return {};
  const active = editor.selection.active;
  const selectedText = editor.selection.isEmpty ? undefined : editor.document.getText(editor.selection).trim().slice(0, 200);
  return {
    cursor: { file: editor.document.uri.fsPath, line: active.line + 1, column: active.character + 1, ...(selectedText ? { selectedText } : {}) },
  };
}

function formatPerf(s: PerfSnapshot): string {
  const f = (v: number | null) => (v === null ? "n/a" : `${v.toFixed(2)} ms`);
  return `module eval ${f(s.moduleEvalMs)}, host gap ${f(s.hostGapMs)}, activate ${f(s.activateMs)}, sidebar ready ${f(s.sidebarReadyMs)}, background init ${f(s.backgroundInitMs)}`;
}
