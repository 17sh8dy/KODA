/** Pending previews, approval, and the history that makes changes undoable. */
import type { Changeset, Proposal } from "@koda/core";
import * as vscode from "vscode";
import type { ProposalStatus } from "../sidebar/protocol.js";
import { toProposalView, type ProposalView } from "../sidebar/view.js";
import { prepare, unsavedSources, write } from "./apply.js";

interface HistoryEntry {
  readonly id: string;
  readonly title: string;
  readonly inverse: Changeset;
}

type Ok = Extract<Proposal, { ok: true }>;

const SCHEME = "koda-preview";
const HISTORY_KEY = "koda.history";
const MAX_HISTORY = 20;

export class ChangeController {
  readonly #pending = new Map<string, Ok>();
  readonly #contents = new Map<string, string>();
  #busy = false;
  #nextId = 1;

  constructor(
    private readonly state: vscode.Memento,
    private readonly folder: () => vscode.Uri | undefined,
    private readonly report: (status: ProposalStatus) => void,
    /** Tells the analysis worker which files changed. */
    private readonly changed: (files: string[]) => Promise<unknown>,
  ) {}

  register(): vscode.Disposable {
    return vscode.workspace.registerTextDocumentContentProvider(SCHEME, {
      provideTextDocumentContent: (uri) => this.#contents.get(uri.path) ?? "This preview has expired.",
    });
  }

  /** Remembers a proposal for approval and returns what the sidebar shows. */
  offer(proposal: Proposal): ProposalView {
    const id = `${Date.now().toString(36)}-${this.#nextId++}`;
    if (proposal.ok) this.#pending.set(id, proposal);
    return toProposalView(id, proposal);
  }

  async diff(id: string, path: string): Promise<void> {
    const proposal = this.#pending.get(id);
    const folder = this.folder();
    if (!proposal || !folder) return;
    const prepared = await prepare(folder, proposal.changeset);
    if (!prepared.ok) return void vscode.window.showWarningMessage(`KODA: ${prepared.message}`);
    const change = prepared.value.changes.find((c) => c.path === path);
    if (!change) return;
    const side = (name: string, text: string) => {
      const uri = vscode.Uri.from({ scheme: SCHEME, path: `/${id}/${name}/${path}` });
      this.#contents.set(uri.path, text);
      return uri;
    };
    await vscode.commands.executeCommand("vscode.diff", side("before", change.before ?? ""), side("after", change.after ?? ""), `${path} (KODA preview)`);
  }

  reject(id: string): void {
    if (this.#pending.delete(id)) this.report({ id, state: "rejected", message: "Rejected. Nothing was changed." });
  }

  async approve(id: string): Promise<void> {
    const proposal = this.#pending.get(id);
    const folder = this.folder();
    if (!proposal || !folder) return this.report({ id, state: "failed", message: "This preview has expired. Ask again." });
    if (this.#busy) return this.report({ id, state: "pending", message: "Another change is being applied." });
    this.#busy = true;
    try {
      if (!(await confirmRisk(proposal))) return this.report({ id, state: "pending", message: "Not applied." });
      const result = await write(folder, proposal.changeset);
      if (!result.ok) return this.report({ id, state: "pending", message: result.message });
      this.#pending.delete(id);
      const history = [...this.#history(), { id, title: proposal.title, inverse: result.value.inverse }].slice(-MAX_HISTORY);
      await this.state.update(HISTORY_KEY, history);
      await this.#notify(folder, proposal.changeset);
      const { unsaved } = result.value;
      this.report({ id, state: "applied", message: unsaved.length > 0 ? `Applied, but not saved: ${unsaved.join(", ")}` : "Applied and saved." });
    } finally {
      this.#busy = false;
    }
  }

  /** Reverses one applied change, or the latest one. Refused if a file was edited since. */
  async undo(id?: string): Promise<void> {
    const folder = this.folder();
    const history = this.#history();
    const entry = id ? history.find((h) => h.id === id) : history.at(-1);
    if (!folder || !entry) {
      if (id) this.report({ id, state: "failed", message: "That change is no longer in the history." });
      else void vscode.window.showInformationMessage("KODA: there is nothing to undo.");
      return;
    }
    if (this.#busy) return this.report({ id: entry.id, state: "applied", message: "Another change is being applied." });
    this.#busy = true;
    try {
      const result = await write(folder, entry.inverse, true);
      if (!result.ok) {
        const message = `Can't undo "${entry.title}". ${result.message}`;
        void vscode.window.showWarningMessage(`KODA: ${message}`);
        return this.report({ id: entry.id, state: "applied", message });
      }
      await this.state.update(HISTORY_KEY, history.filter((h) => h !== entry));
      await this.#notify(folder, entry.inverse);
      this.report({ id: entry.id, state: "undone", message: "Undone." });
      if (!id) void vscode.window.showInformationMessage(`KODA: undid "${entry.title}".`);
    } finally {
      this.#busy = false;
    }
  }

  #history(): HistoryEntry[] {
    return this.state.get<HistoryEntry[]>(HISTORY_KEY, []);
  }

  async #notify(folder: vscode.Uri, changeset: Changeset): Promise<void> {
    await this.changed(changeset.operations.map((op) => vscode.Uri.joinPath(folder, op.kind === "move" ? op.from : op.path).fsPath));
  }
}

/** A second, explicit confirmation when the change is not known to be safe (ADR 0011). */
async function confirmRisk(proposal: Ok): Promise<boolean> {
  const verification = proposal.verification;
  if (verification && verification.introduced.length === 0) return true;
  const detail = verification
    ? verification.introduced
        .slice(0, 5)
        .map((d) => `${d.location.file}:${d.location.line} ${d.message}`)
        .join("\n")
    : "KODA could not check this change for compiler errors.";
  const message = verification ? `This change introduces ${verification.introduced.length} compiler error(s).` : "This change is not verified.";
  return (await vscode.window.showWarningMessage(message, { modal: true, detail }, "Apply anyway")) === "Apply anyway";
}
