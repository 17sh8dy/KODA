// Sidebar webview script. Renders text with textContent only (never innerHTML).
(function () {
  // eslint-disable-next-line no-undef
  const vscode = acquireVsCodeApi();
  const form = document.getElementById("form");
  const input = document.getElementById("input");
  const log = document.getElementById("log");
  const status = document.getElementById("status");

  function append(kind, text) {
    const entry = document.createElement("div");
    entry.className = "msg " + kind;
    entry.textContent = text;
    log.appendChild(entry);
    log.scrollTop = log.scrollHeight;
  }

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (!message || typeof message !== "object" || typeof message.text !== "string") return;
    if (message.type === "reply") append("koda", message.text);
    else if (message.type === "status") status.textContent = message.text;
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    append("user", text);
    vscode.postMessage({ type: "instruction", text });
    input.value = "";
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  vscode.postMessage({ type: "ready" });
})();
