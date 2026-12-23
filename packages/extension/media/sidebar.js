// Sidebar webview script. Renders text with textContent only (never innerHTML).
(function () {
  // eslint-disable-next-line no-undef
  const vscode = acquireVsCodeApi();
  const form = document.getElementById("form");
  const input = document.getElementById("input");
  const sendButton = document.getElementById("send");
  const log = document.getElementById("log");
  const status = document.getElementById("status");
  const statusText = document.getElementById("status-text");

  const ICONS = {
    logo: ["M8 5 3 12l5 7", "M16 5l5 7-5 7", "M11 6v12", "M11 12l4-4", "M11 12l4 4"],
    check: ["M5 12.5l4.5 4.5L19 7.5"],
    again: ["M4 12a8 8 0 1 0 2.6-5.9", "M4 4v4.5h4.5"],
    warning: ["M12 4 2.5 20h19L12 4z", "M12 10v4.5", "M12 17.2v.1"],
  };

  // ---- small helpers ----

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    for (const d of ICONS[name]) {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
    }
    return svg;
  }

  /** Text in which `name` is shown as code. */
  function rich(tag, className, text) {
    const node = el(tag, className);
    String(text || "")
      .split("`")
      .forEach((part, index) => {
        if (part) node.appendChild(index % 2 === 1 ? el("code", "", part) : document.createTextNode(part));
      });
    return node;
  }

  const strings = (value) => (Array.isArray(value) ? value.filter((s) => typeof s === "string") : []);
  const objects = (value) => (Array.isArray(value) ? value.filter((o) => o && typeof o === "object") : []);
  const count = (n, word) => n + " " + word + (n === 1 ? "" : "s");

  function button(className, label, onClick) {
    const node = el("button", className, label);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  // ---- turns: one request and everything KODA answered to it ----

  /** Turns still waiting for an answer, oldest first. */
  const waiting = [];
  let welcome;

  function scrollTo(turn) {
    // Show the end of the conversation, but never scroll past the start of a long answer.
    const top = turn.offsetTop - log.offsetTop;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    log.scrollTo({ top: Math.min(top, log.scrollHeight - log.clientHeight), behavior: reduce ? "auto" : "smooth" });
  }

  function newTurn() {
    if (welcome) {
      welcome.remove();
      welcome = undefined;
    }
    const turn = el("section", "turn");
    log.appendChild(turn);
    return turn;
  }

  function send(text) {
    const turn = newTurn();
    const asked = el("div", "asked");
    const again = button("again", undefined, () => fill(text));
    again.title = "Put this back in the box, to change it or send it again";
    again.setAttribute("aria-label", again.title);
    again.appendChild(icon("again"));
    asked.append(again, el("div", "said", text));
    turn.appendChild(asked);
    const thinking = el("div", "thinking");
    thinking.setAttribute("aria-label", "Working");
    thinking.append(el("span"), el("span"), el("span"));
    turn.appendChild(thinking);
    waiting.push({ turn, thinking });
    scrollTo(turn);
    vscode.postMessage({ type: "instruction", text });
  }

  function answer(...nodes) {
    const next = waiting.shift();
    const turn = next ? next.turn : newTurn();
    if (next) next.thinking.remove();
    turn.append(...nodes.filter(Boolean));
    scrollTo(turn);
  }

  // ---- parts of an answer ----

  /** Places in code, grouped under their file. */
  function places(locations) {
    const out = document.createDocumentFragment();
    let group;
    let file;
    for (const loc of objects(locations)) {
      if (!group || loc.file !== file) {
        file = loc.file;
        group = el("div", "group");
        group.appendChild(el("div", "file", String(file)));
        out.appendChild(group);
      }
      const row = button("row", undefined, () => vscode.postMessage({ type: "open", file: loc.file, line: loc.line, column: loc.column }));
      row.title = "Open " + loc.label;
      row.append(el("span", "number", String(loc.line)), el("span", "code", loc.preview || "Open"));
      group.appendChild(row);
    }
    return out;
  }

  /** A line that may start with ✓ or ⚠, shown as an icon. */
  function checkLine(text) {
    const mark = text[0];
    if (mark !== "✓" && mark !== "⚠") return el("div", "line", text);
    const line = el("div", "check " + (mark === "✓" ? "ok" : "warn"));
    line.append(icon(mark === "✓" ? "check" : "warning"), el("span", "", text.slice(1).trim()));
    return line;
  }

  function resultNode(result) {
    const node = el("div", "answer");
    node.appendChild(rich("div", "title", result.title));
    for (const line of strings(result.lines)) node.appendChild(el("div", "line", line));
    node.appendChild(places(result.locations));
    return node;
  }

  const spelling = (view) => {
    const fixes = strings(view.corrections);
    return fixes.length > 0 ? el("div", "muted", "Read as " + fixes.join(", ")) : undefined;
  };

  function stepLines(view) {
    return objects(view.steps).map((step) => {
      const operation = String(step.operation || "").replace(/^s\d+: /, "");
      return el("div", "", [operation, ...strings(step.slots)].join(" · "));
    });
  }

  /** How the request was interpreted: out of the way, but always available. */
  function readingNode(view) {
    const node = el("details", "reading");
    node.appendChild(el("summary", "", "How KODA read this"));
    node.append(...stepLines(view));
    for (const text of [view.confidence, view.note]) if (typeof text === "string" && text) node.appendChild(el("div", "", text));
    return node;
  }

  /** A question back, a refusal, or an understood request with nothing to show for it. */
  function interpretationNode(view) {
    const node = el("div", "answer");
    const asks = typeof view.question === "string";
    node.appendChild(rich("div", "title", asks ? view.question : view.headline));
    if (!asks) {
      node.append(...stepLines(view));
      if (typeof view.note === "string") node.appendChild(el("div", "line muted", view.note));
    }
    const choices = strings(view.choices);
    if (choices.length > 0) {
      const retries = Array.isArray(view.retries) ? view.retries : [];
      const list = el("div", "choices");
      choices.forEach((choice, index) => {
        const retry = retries[index];
        list.appendChild(typeof retry === "string" && retry ? button("choice", choice, () => send(retry)) : el("span", "choice", choice));
      });
      node.appendChild(list);
      if (asks && choices.some((_, index) => !retries[index]) && typeof view.note === "string") node.appendChild(el("div", "line muted", view.note));
    }
    return node;
  }

  const proposals = new Map();

  function proposalNode(p) {
    const node = el("div", p.ok ? "answer change" : "answer");
    node.appendChild(rich("div", "title", p.title));
    for (const line of strings(p.lines)) node.appendChild(checkLine(line));
    node.appendChild(places(p.locations));
    const options = objects(p.options);
    if (options.length > 0) {
      const list = el("div", "choices");
      for (const option of options) list.appendChild(button("choice", String(option.label), () => send(String(option.request))));
      node.appendChild(list);
    }
    if (!p.ok) return node;

    const files = objects(p.files);
    const details = el("details", "files");
    details.open = !p.expandFirst;
    details.appendChild(el("summary", "", count(files.length, "file") + (p.expandFirst ? " · open this list to enable Apply" : " · click one to see the diff")));
    for (const file of files) {
      const row = button("row", undefined, () => vscode.postMessage({ type: "diff", id: p.id, file: file.path }));
      row.append(el("span", "path", String(file.path)), el("span", "count", file.created ? "new file" : count(Number(file.edits) || 0, "change")));
      details.appendChild(row);
    }

    const act = (type) => {
      for (const control of [apply, reject, undo]) control.disabled = true;
      vscode.postMessage({ type, id: p.id });
    };
    const apply = button("button", "Apply", () => act("approve"));
    const reject = button("button quiet", "Reject", () => act("reject"));
    const undo = button("button quiet", "Undo", () => act("undo"));
    const outcome = el("span", "outcome");
    outcome.setAttribute("role", "status");
    apply.disabled = !!p.expandFirst;
    details.addEventListener("toggle", () => {
      if (details.open && !reject.disabled) apply.disabled = false;
    });
    undo.hidden = true;
    const actions = el("div", "actions");
    actions.append(apply, reject, outcome, undo);
    node.append(details, actions);
    proposals.set(p.id, { apply, reject, undo, outcome });
    return node;
  }

  function updateProposal(message) {
    const controls = proposals.get(message.id);
    if (!controls) return;
    const { apply, reject, undo, outcome } = controls;
    outcome.textContent = String(message.message || "");
    apply.disabled = reject.disabled = undo.disabled = false;
    apply.hidden = reject.hidden = message.state !== "pending";
    undo.hidden = message.state !== "applied";
  }

  function showStatus(text) {
    const kind = /^Ready/.test(text) ? "ready" : /failed/i.test(text) ? "failed" : /…$/.test(text) ? "busy" : "";
    status.className = "status " + kind;
    status.title = text;
    // The indexing time stays in the tooltip.
    statusText.textContent = text.replace(/ \(indexed in .*\)$/, "").replace(" — ", " · ");
  }

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (!message || typeof message !== "object") return;
    if (message.type === "reply" && typeof message.text === "string") answer(el("div", "answer", message.text));
    else if (message.type === "status" && typeof message.text === "string") showStatus(message.text);
    else if (message.type === "interpretation" && message.view && typeof message.view === "object") {
      const { view } = message;
      const shown = objects(message.results).map(resultNode);
      if (message.proposal && typeof message.proposal === "object") shown.push(proposalNode(message.proposal));
      if (shown.length > 0) answer(spelling(view), ...shown, readingNode(view));
      else answer(spelling(view), interpretationNode(view));
    } else if (message.type === "proposalStatus") updateProposal(message);
  });

  // ---- composer ----

  let lastSent = "";
  const refreshSend = () => (sendButton.disabled = input.value.trim() === "");

  function fill(text) {
    input.value = text;
    refreshSend();
    input.focus();
    // Select the first <placeholder>, so typing replaces it.
    const placeholder = /<\w+>/.exec(text);
    if (placeholder) input.setSelectionRange(placeholder.index, placeholder.index + placeholder[0].length);
    else input.setSelectionRange(text.length, text.length);
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    lastSent = text;
    input.value = "";
    refreshSend();
    send(text);
  });

  input.addEventListener("input", refreshSend);
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    } else if (event.key === "ArrowUp" && input.value === "" && lastSent) {
      event.preventDefault();
      fill(lastSent);
    }
  });

  // ---- welcome ----

  welcome = el("div", "welcome");
  welcome.append(icon("logo"), el("div", "title", "Ask about your code"), el("p", "", "Changes are always previewed first. Nothing is written until you press Apply."));
  for (const example of ["explain this", "fix this error", "fix all errors in this file", "find usages of <name>", "where is <name> defined", "rename <name> to <newName>", "delete <name>", "create a class called <name>", "create a class <name> with a field <field>: string", "create a scene with lights and orbit controls", "write tests for <name>", "save this as a snippet called <name>", "my snippets"]) {
    welcome.appendChild(button("row", example, () => fill(example)));
  }
  log.appendChild(welcome);
  refreshSend();

  vscode.postMessage({ type: "ready" });
})();
