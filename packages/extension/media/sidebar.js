// Sidebar webview script. Renders text with textContent only (never innerHTML).
(function () {
  // eslint-disable-next-line no-undef
  const vscode = acquireVsCodeApi();
  const form = document.getElementById("form");
  const input = document.getElementById("input");
  const log = document.getElementById("log");
  const status = document.getElementById("status");

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function append(node) {
    log.appendChild(node);
    log.scrollTop = log.scrollHeight;
  }

  function strings(value) {
    return Array.isArray(value) ? value.filter((s) => typeof s === "string") : [];
  }

  function renderInterpretation(view) {
    if (!view || typeof view !== "object") return;
    const card = el("div", "msg koda card " + (typeof view.disposition === "string" ? view.disposition : ""));
    card.appendChild(el("div", "headline", String(view.headline || "")));
    if (Array.isArray(view.steps)) {
      for (const step of view.steps) {
        if (!step || typeof step !== "object") continue;
        const s = el("div", "step");
        s.appendChild(el("div", "op", String(step.operation || "")));
        for (const slot of strings(step.slots)) s.appendChild(el("div", "slot", slot));
        card.appendChild(s);
      }
    }
    if (typeof view.question === "string") card.appendChild(el("div", "question", view.question));
    const choices = strings(view.choices);
    if (choices.length > 0) {
      const list = el("ul", "choices");
      for (const c of choices) list.appendChild(el("li", "", c));
      card.appendChild(list);
    }
    const corrections = strings(view.corrections);
    if (corrections.length > 0) card.appendChild(el("div", "meta", "Read as: " + corrections.join(", ")));
    if (typeof view.confidence === "string") card.appendChild(el("div", "meta", view.confidence));
    if (typeof view.note === "string") card.appendChild(el("div", "note", view.note));
    append(card);
  }

  function renderResults(results) {
    if (!Array.isArray(results)) return;
    for (const result of results) {
      if (!result || typeof result !== "object") continue;
      const card = el("div", "msg koda card result");
      card.appendChild(el("div", "headline", String(result.title || "")));
      for (const line of strings(result.lines)) card.appendChild(el("div", "line", line));
      if (Array.isArray(result.locations) && result.locations.length > 0) {
        const list = el("ul", "locations");
        for (const loc of result.locations) {
          if (!loc || typeof loc !== "object") continue;
          const item = el("li");
          const link = el("a", "location", String(loc.label || ""));
          link.href = "#";
          link.addEventListener("click", (event) => {
            event.preventDefault();
            vscode.postMessage({ type: "open", file: loc.file, line: loc.line, column: loc.column });
          });
          item.appendChild(link);
          if (typeof loc.preview === "string" && loc.preview) item.appendChild(el("span", "preview", " " + loc.preview));
          list.appendChild(item);
        }
        card.appendChild(list);
      }
      append(card);
    }
  }

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (!message || typeof message !== "object") return;
    if (message.type === "reply" && typeof message.text === "string") append(el("div", "msg koda", message.text));
    else if (message.type === "status" && typeof message.text === "string") status.textContent = message.text;
    else if (message.type === "interpretation") {
      renderInterpretation(message.view);
      renderResults(message.results);
    }
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    append(el("div", "msg user", text));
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
