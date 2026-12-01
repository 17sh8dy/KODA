// Runs inside the VS Code extension host (loaded by @vscode/test-electron).
import * as assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import * as vscode from "vscode";
import type { KodaApi } from "../../src/extension.js";
import type { PerfSnapshot } from "../../src/perf.js";

export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension<KodaApi>("koda-local.koda");
  assert.ok(extension, "Koda extension not found");
  assert.equal(extension.isActive, false, "Koda must not activate at startup");

  const api = await extension.activate();
  const afterActivate = api.perf();
  assert.notEqual(afterActivate.activateMs, null, "activate() duration must be recorded");
  assert.equal(api.isReady(), false, "the interpreter must not be built during activation");
  assert.equal(afterActivate.marks.initStart, undefined, "background init must not start during activation");
  assert.equal(afterActivate.marks.sidebarResolveStart, undefined, "activation must not resolve the sidebar");

  const commands = await vscode.commands.getCommands(true);
  for (const command of ["koda.focusSidebar", "koda.showLog"]) {
    assert.ok(commands.includes(command), `command ${command} not registered`);
  }

  await vscode.commands.executeCommand("koda.focusSidebar");
  const snapshot = await waitFor(() => {
    const s = api.perf();
    return s.marks.initEnd !== undefined ? s : undefined;
  }, 20_000);

  const m = snapshot.marks as Required<PerfSnapshot["marks"]>;
  assert.equal(snapshot.initStartedDuringActivate, false);
  assert.ok(m.activateEnd <= m.sidebarResolveStart, "sidebar resolved before activate() returned");
  assert.ok(m.sidebarResolveStart <= m.sidebarReady, "sidebar ready before it was resolved");
  assert.ok(m.sidebarReady <= m.initStart, "background init started before the sidebar was ready");
  assert.equal(api.isReady(), true, "background init must build the interpreter");

  const out = process.env.KODA_PERF_OUT;
  if (out) {
    const runtime = { node: process.versions.node, electron: process.versions.electron ?? null, vscode: vscode.version };
    writeFileSync(out, JSON.stringify({ perf: snapshot, runtime }, null, 2));
  }
}

async function waitFor<T>(probe: () => T | undefined, timeoutMs: number): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = probe();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`Timed out after ${timeoutMs} ms`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
