/** Messages crossing the webview trust boundary. Pure: no vscode import, unit-testable. */
import type { InterpretationView, ProposalView, ResultView } from "./view.js";

export const MAX_INSTRUCTION_LENGTH = 4000;

/** Webview → extension host. */
export type WebviewMessage =
  | { readonly type: "ready" }
  | { readonly type: "instruction"; readonly text: string }
  /** Open a workspace-relative file at a position (from a clicked result). */
  | { readonly type: "open"; readonly file: string; readonly line: number; readonly column: number }
  /** Act on a previewed change. Approval is the only way anything gets written. */
  | { readonly type: "approve" | "reject" | "undo"; readonly id: string }
  | { readonly type: "diff"; readonly id: string; readonly file: string };

export interface ProposalStatus {
  readonly id: string;
  readonly state: "pending" | "applied" | "rejected" | "undone" | "failed";
  readonly message: string;
}

/** Extension host → webview. All strings are rendered with textContent, never as HTML. */
export type HostMessage =
  | { readonly type: "reply"; readonly text: string }
  | { readonly type: "status"; readonly text: string }
  | ({ readonly type: "proposalStatus" } & ProposalStatus)
  | { readonly type: "interpretation"; readonly view: InterpretationView; readonly results: readonly ResultView[]; readonly proposal?: ProposalView };

const isId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9-]{1,40}$/.test(id);

const isPosition = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 1_000_000;

/** A workspace-relative path that cannot escape the workspace. */
export function isSafeRelativePath(file: unknown): file is string {
  if (typeof file !== "string" || file.length === 0 || file.length > 1000) return false;
  if (/^[a-zA-Z]:|^[\\/]|\0/.test(file)) return false;
  return !file.split(/[\\/]/).some((part) => part === ".." || part === "");
}

/** Returns a validated message, or null for anything malformed. Unknown fields are rejected. */
export function parseWebviewMessage(raw: unknown): WebviewMessage | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const message = raw as Record<string, unknown>;
  const keys = Object.keys(message).sort().join(",");

  if (message.type === "ready" && keys === "type") return { type: "ready" };

  if (message.type === "instruction" && keys === "text,type" && typeof message.text === "string") {
    const text = message.text.trim();
    if (text.length === 0 || text.length > MAX_INSTRUCTION_LENGTH) return null;
    return { type: "instruction", text };
  }

  if (message.type === "open" && keys === "column,file,line,type" && isSafeRelativePath(message.file) && isPosition(message.line) && isPosition(message.column)) {
    return { type: "open", file: message.file, line: message.line, column: message.column };
  }
  if ((message.type === "approve" || message.type === "reject" || message.type === "undo") && keys === "id,type" && isId(message.id)) {
    return { type: message.type, id: message.id };
  }
  if (message.type === "diff" && keys === "file,id,type" && isId(message.id) && isSafeRelativePath(message.file)) {
    return { type: "diff", id: message.id, file: message.file };
  }
  return null;
}
