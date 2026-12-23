// Runs inside the VS Code extension host (loaded by @vscode/test-electron), with the game fixture
// project open as the workspace.
import * as assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { editFile } from "@koda/core";
import * as vscode from "vscode";
import { write } from "../../src/changes/apply.js";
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

  const created = await api.ask("create a class called Shield in src/items");
  assert.ok(created.type === "interpretation" && created.proposal?.ok, "creating a class must be proposed");
  assert.deepEqual(created.proposal.files, [{ path: "src/items/Shield.ts", edits: 1, created: true }]);
  const several = await api.ask("create a class Crate in src/items with a field size: number and a method open()");
  assert.ok(several.type === "interpretation" && several.proposal?.ok, "several creations must make one proposal");
  assert.equal(several.proposal.title, "3 changes in 1 file");
  const nothing = await api.ask("fix all errors in the project");
  assert.ok(nothing.type === "interpretation" && nothing.proposal?.ok === false, "a project without errors has nothing to fix");
  assert.equal(nothing.proposal.title, "Nothing to fix");
  // A preview or output in front must not make KODA forget the file being worked in.
  const [source] = await vscode.workspace.findFiles("**/*.ts", undefined, 1);
  await vscode.window.showTextDocument(source!);
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ content: "not a file" }));
  const here = await api.ask("fix this error");
  assert.ok(here.type === "interpretation" && here.proposal?.ok === false);
  assert.equal(here.proposal.title, "Nothing to fix", "the last file must be used");
  await vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
  await checkSnippets(api);
  await checkWriting();

  const out = process.env.KODA_PERF_OUT;
  if (out) {
    const runtime = { node: process.versions.node, electron: process.versions.electron ?? null, vscode: vscode.version };
    writeFileSync(out, JSON.stringify({ perf: snapshot, runtime }, null, 2));
  }
}

/** Saves, uses and deletes a snippet; it is kept in the test instance's own storage. */
async function checkSnippets(api: KodaApi): Promise<void> {
  const ask = async (text: string) => {
    const reply = await api.ask(text);
    assert.ok(reply.type === "interpretation" && reply.proposal, `no answer to "${text}"`);
    return reply.proposal;
  };
  assert.equal((await ask("save the class Enemy as a snippet called foe")).title, 'Saved the snippet "foe"');
  assert.equal((await ask("save the class Enemy as a snippet called Foe")).title, 'You already have a snippet called "foe"', "a snippet must not be replaced without asking");
  const added = await ask("add foe called Ghost in src/items/Ghost.ts");
  assert.ok(added.ok, "adding a snippet must be proposed");
  assert.deepEqual(added.files, [{ path: "src/items/Ghost.ts", edits: 1, created: true }]);
  assert.equal((await ask("my snippets")).title, "Your snippet");
  assert.equal((await ask("delete snippet foe")).title, 'Deleted the snippet "foe"');
  assert.equal((await ask("my snippets")).title, "No snippets yet");
}

/** Applies and undoes real changes in a throwaway folder: an edited and a created JavaScript file. */
async function checkWriting(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "koda-write-"));
  try {
    const folder = vscode.Uri.file(dir);
    const [edited, added] = [join(dir, "a.js"), join(dir, "new", "b.js")];
    const base = "exports.a = 1;\r\n";
    writeFileSync(edited, base);
    const change = {
      description: "test",
      operations: [editFile("a.js", base, [{ start: 8, end: 9, newText: "z" }]), { kind: "create" as const, path: "new/b.js", content: "exports.b = 2;\n" }],
    };
    const applied = await write(folder, change);
    assert.ok(applied.ok, applied.ok ? "" : applied.message);
    assert.equal(readFileSync(edited, "utf8"), "exports.z = 1;\r\n");
    assert.equal(readFileSync(added, "utf8"), "exports.b = 2;\n");

    assert.equal((await write(folder, { ...change, operations: [change.operations[1]!] })).ok, false, "an existing file must not be overwritten");
    assert.equal((await write(folder, applied.value.inverse)).ok, false, "only undo may delete a file");
    const undone = await write(folder, applied.value.inverse, true);
    assert.ok(undone.ok, undone.ok ? "" : undone.message);
    assert.equal(readFileSync(edited, "utf8"), base);
    assert.equal(existsSync(added), false, "undo must remove the created file");

    const again = await write(folder, { ...change, operations: [change.operations[1]!] });
    assert.ok(again.ok);
    writeFileSync(added, "exports.mine = 3;\n");
    assert.equal((await write(folder, again.value.inverse, true)).ok, false, "undo must not delete a file that was edited since");
    assert.equal(existsSync(added), true);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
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
