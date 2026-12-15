// Runs inside the VS Code extension host (loaded by @vscode/test-electron), with the game fixture
// project open as the workspace.
import * as assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import * as vscode from "vscode";
import type { KodaApi } from "../../src/extension.js";
import type { PerfSnapshot } from "../../src/perf.js";

export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension<KodaApi>("NovaDevTools.koda-nova");
  assert.ok(extension, "Koda extension not found");
  assert.equal(extension.isActive, false, "Koda must not activate at startup");

  const api = await extension.activate();
  const afterActivate = api.perf();
  assert.notEqual(afterActivate.activateMs, null, "activate() duration must be recorded");
  assert.equal(api.isReady(), false, "nothing may be indexed during activation");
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
  }, 60_000);

  const m = snapshot.marks as Required<PerfSnapshot["marks"]>;
  assert.equal(snapshot.initStartedDuringActivate, false);
  assert.ok(m.activateEnd <= m.sidebarResolveStart, "sidebar resolved before activate() returned");
  assert.ok(m.sidebarResolveStart <= m.sidebarReady, "sidebar ready before it was resolved");
  assert.ok(m.sidebarReady <= m.initStart, "background init started before the sidebar was ready");
  assert.equal(api.isReady(), true, "background init must start the worker and index the workspace");

  // End to end through the analysis worker, against the real fixture project.
  const usages = await api.ask("find usages of takeDamage");
  assert.equal(usages.type, "interpretation");
  if (usages.type === "interpretation") {
    assert.equal(usages.view.disposition, "execute");
    assert.deepEqual(
      usages.results[0]?.locations.map((l) => l.label),
      ["src/enemies/Enemy.ts:8"],
    );
  }
  const rename = await api.ask("rename speed to moveSpeed");
  assert.ok(rename.type === "interpretation" && rename.view.disposition === "preview" && rename.results.length === 0, "writes must not execute");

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
