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

  function button(label, className, onClick) {
    const node = el("button", className, label);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  function link(label, onClick) {
    const node = el("a", "location", label);
    node.href = "#";
    node.addEventListener("click", (event) => {
      event.preventDefault();
      onClick();
    });
    return node;
  }

  function send(text) {
    append(el("div", "msg user", text));
    vscode.postMessage({ type: "instruction", text });
  }

  function appendLocations(card, locations) {
    if (!Array.isArray(locations) || locations.length === 0) return;
    const list = el("ul", "locations");
    for (const loc of locations) {
      if (!loc || typeof loc !== "object") continue;
      const item = el("li");
      item.appendChild(link(String(loc.label || ""), () => vscode.postMessage({ type: "open", file: loc.file, line: loc.line, column: loc.column })));
      if (typeof loc.preview === "string" && loc.preview) item.appendChild(el("span", "preview", " " + loc.preview));
      list.appendChild(item);
    }
    card.appendChild(list);
  }

  const proposals = new Map();

  function renderProposal(p) {
    if (!p || typeof p !== "object") return;
    const card = el("div", "msg koda card proposal " + (p.ok ? "preview" : "refuse"));
    card.appendChild(el("div", "headline", String(p.title || "")));
    for (const line of strings(p.lines)) card.appendChild(el("div", "line", line));
    appendLocations(card, p.locations);
    if (p.ok) {
      const files = Array.isArray(p.files) ? p.files : [];
      const details = el("details");
      details.open = !p.expandFirst;
      details.appendChild(el("summary", "", files.length + " file(s) — click a file to see the diff"));
      const list = el("ul", "locations");
      for (const file of files) {
        const item = el("li");
        item.appendChild(link(String(file.path), () => vscode.postMessage({ type: "diff", id: p.id, file: file.path })));
        item.appendChild(el("span", "preview", " " + file.edits + " change(s)"));
        list.appendChild(item);
      }
      details.appendChild(list);
      card.appendChild(details);

      const actions = el("div", "actions");
      const note = el("div", "meta");
      let undo, apply, reject;
      const act = (type) => {
        apply.disabled = reject.disabled = undo.disabled = true;
        vscode.postMessage({ type, id: p.id });
      };
      apply = button("Apply", "", () => act("approve"));
      reject = button("Reject", "secondary", () => act("reject"));
      undo = button("Undo", "secondary", () => act("undo"));
      apply.disabled = !!p.expandFirst;
      details.addEventListener("toggle", () => {
        if (details.open && !reject.disabled) apply.disabled = false;
      });
      undo.hidden = true;
      actions.append(apply, reject, undo);
      card.append(actions, note);
      proposals.set(p.id, { apply, reject, undo, note });
    }
    append(card);
  }

  function updateProposal(message) {
    const controls = proposals.get(message.id);
    if (!controls) return;
    const { apply, reject, undo, note } = controls;
    note.textContent = String(message.message || "");
    apply.disabled = reject.disabled = undo.disabled = false;
    apply.hidden = reject.hidden = message.state !== "pending";
    undo.hidden = message.state !== "applied";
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
      const retries = Array.isArray(view.retries) ? view.retries : [];
      choices.forEach((choice, index) => {
        const item = el("li");
        const retry = retries[index];
        item.appendChild(typeof retry === "string" && retry ? button(choice, "secondary", () => send(retry)) : el("span", "", choice));
        list.appendChild(item);
      });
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
      appendLocations(card, result.locations);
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
      renderProposal(message.proposal);
    } else if (message.type === "proposalStatus") updateProposal(message);
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    send(text);
    input.value = "";
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  const welcome = el("div", "msg koda");
  welcome.appendChild(el("div", "", "Ask about your TypeScript or JavaScript project, or ask for a rename or delete. Nothing is changed without your approval. For example:"));
  const examples = el("ul", "choices");
  for (const example of ["explain this", "find usages of <name>", "where is <name> defined", "rename <name> to <newName>", "delete <name>"]) {
    const item = el("li");
    item.appendChild(
      button(example, "secondary", () => {
        input.value = example;
        input.focus();
      }),
    );
    examples.appendChild(item);
  }
  welcome.appendChild(examples);
  append(welcome);

  vscode.postMessage({ type: "ready" });
})();
