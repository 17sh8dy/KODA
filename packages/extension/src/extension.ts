import { CORE_VERSION } from "@koda/core";
import * as vscode from "vscode";
import { runBackgroundInit } from "./background/init.js";
import { PerfMarks, type PerfSnapshot } from "./perf.js";
import { SidebarProvider } from "./sidebar/provider.js";

declare global {
  // Set by the esbuild banner/footer: the first and last statements of the bundle.
  var __kodaModuleStart: number | undefined;
  var __kodaModuleEnd: number | undefined;
}

/** Exported for integration and performance tests. */
export interface KodaApi {
  perf(): PerfSnapshot;
}

/**
 * Registrations only (ADR 0006): no file system access, no analysis, no background work.
 * Background initialization starts after the sidebar reports it is ready.
 */
export function activate(context: vscode.ExtensionContext): KodaApi {
  const perf = new PerfMarks();
  if (globalThis.__kodaModuleStart !== undefined) perf.mark("moduleStart", globalThis.__kodaModuleStart);
  if (globalThis.__kodaModuleEnd !== undefined) perf.mark("moduleEnd", globalThis.__kodaModuleEnd);
  perf.mark("activateStart");

  const log = vscode.window.createOutputChannel("Koda", { log: true });
  const cancellation = new vscode.CancellationTokenSource();
  let initStarted = false;

  const sidebar: SidebarProvider = new SidebarProvider(context.extensionUri, {
    log,
    onResolve: () => perf.mark("sidebarResolveStart"),
    onReady: () => {
      perf.mark("sidebarReady");
      if (initStarted) return;
      initStarted = true;
      perf.mark("initStart");
      void runBackgroundInit(cancellation.token, (status) => sidebar.setStatus(status)).then(
        (outcome) => {
          perf.mark("initEnd");
          log.info(`Background initialization ${outcome}. ${formatPerf(perf.snapshot())}`);
        },
        (error: unknown) => log.error(`Background initialization failed: ${String(error)}`),
      );
    },
    onInstruction: (text) => {
      log.info(`Instruction received (${text.length} chars)`);
      return `Koda core v${CORE_VERSION}: instruction understanding is not implemented yet (Phase 1).`;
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
  return { perf: () => perf.snapshot() };
}

export function deactivate(): void {
  // Disposables registered in activate() cancel background work.
}

function formatPerf(s: PerfSnapshot): string {
  const f = (v: number | null) => (v === null ? "n/a" : `${v.toFixed(2)} ms`);
  return `module eval ${f(s.moduleEvalMs)}, host gap ${f(s.hostGapMs)}, activate ${f(s.activateMs)},sidebar ready ${f(s.sidebarReadyMs)}, background init ${f(s.backgroundInitMs)}`;
}
