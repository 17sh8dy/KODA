import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { parseWebviewMessage, type HostMessage } from "./protocol.js";

export interface SidebarHooks {
  /** resolveWebviewView() was called. */
  onResolve(): void;
  /** The webview script has loaded and posted `ready`. */
  onReady(): void;
  /** Returns the reply for a validated instruction. */
  onInstruction(text: string): Promise<HostMessage>;
  onApprove(id: string): void;
  onReject(id: string): void;
  onUndo(id: string): void;
  onDiff(id: string, file: string): void;
  /** Opens a validated workspace-relative location. */
  onOpen(file: string, line: number, column: number): void;
  readonly log: vscode.LogOutputChannel;
}

export class SidebarProvider implements vscode.WebviewViewProvider {
  static readonly viewId = "koda.sidebar";

  #view: vscode.WebviewView | undefined;
  #status = "Idle";

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly hooks: SidebarHooks,
  ) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.hooks.onResolve();
    this.#view = view;
    const media = vscode.Uri.joinPath(this.extensionUri, "media");
    view.webview.options = { enableScripts: true, localResourceRoots: [media] };
    view.webview.html = renderHtml(view.webview, media);

    view.webview.onDidReceiveMessage((raw: unknown) => {
      const message = parseWebviewMessage(raw);
      if (!message) {
        this.hooks.log.warn("Ignored a malformed message from the sidebar webview");
        return;
      }
      if (message.type === "ready") {
        this.hooks.onReady();
        this.post({ type: "status", text: this.#status });
      } else if (message.type === "open") {
        this.hooks.onOpen(message.file, message.line, message.column);
      } else if (message.type === "diff") {
        this.hooks.onDiff(message.id, message.file);
      } else if (message.type === "approve") {
        this.hooks.onApprove(message.id);
      } else if (message.type === "reject") {
        this.hooks.onReject(message.id);
      } else if (message.type === "undo") {
        this.hooks.onUndo(message.id);
      } else if (message.type === "instruction") {
        this.hooks.onInstruction(message.text).then(
          (reply) => this.post(reply),
          (error: unknown) => {
            this.hooks.log.error(`Instruction failed: ${String(error)}`);
            this.post({ type: "reply", text: "Something went wrong — see KODA: Show Log." });
          },
        );
      }
    });
    view.onDidDispose(() => {
      if (this.#view === view) this.#view = undefined;
    });
  }

  setStatus(text: string): void {
    this.#status = text;
    this.post({ type: "status", text });
  }

  post(message: HostMessage): void {
    // HostMessage is plain data (strings, arrays); the webview renders it with textContent only.
    void this.#view?.webview.postMessage(message);
  }
}

function renderHtml(webview: vscode.Webview, media: vscode.Uri): string {
  const nonce = randomBytes(16).toString("base64");
  const css = webview.asWebviewUri(vscode.Uri.joinPath(media, "sidebar.css"));
  const js = webview.asWebviewUri(vscode.Uri.joinPath(media, "sidebar.js"));
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${css}">
<title>KODA</title>
</head>
<body>
<div id="status" class="status" role="status"><span class="dot"></span><span id="status-text" class="text"></span></div>
<div id="log" class="log" role="log" aria-label="Conversation"></div>
<form id="form" class="composer">
  <textarea id="input" rows="1" placeholder="Ask KODA…" aria-label="Instruction"></textarea>
  <button id="send" class="button send" type="submit" aria-label="Send" title="Send (Enter)">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5"/><path d="M6 11l6-6 6 6"/></svg>
  </button>
</form>
<script nonce="${nonce}" src="${js}"></script>
</body>
</html>`;
}
