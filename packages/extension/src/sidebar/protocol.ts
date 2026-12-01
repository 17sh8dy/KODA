/** Messages crossing the webview trust boundary. Pure: no vscode import, unit-testable. */

export const MAX_INSTRUCTION_LENGTH = 4000;

/** Webview → extension host. */
export type WebviewMessage = { readonly type: "ready" } | { readonly type: "instruction"; readonly text: string };

/** Extension host → webview. */
export type HostMessage = { readonly type: "reply"; readonly text: string } | { readonly type: "status"; readonly text: string };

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
  return null;
}
