/**
 * Reads the exact code details in a creation request ("a method reload(amount: number): void to
 * Player") and hands the interpreter a plain sentence ("a method called reload to Player").
 * Purely textual: whether the details are valid code is decided by the language adapter.
 */

import { readFix, type FixScope } from "./fix.js";
import { readRecipes, type RecipeRequest } from "./recipe.js";

export interface CreationDetails {
  readonly name?: string;
  /** Source text between the parentheses. */
  readonly parameters?: string;
  /** Return type of a function or method, or the type of a field. */
  readonly type?: string;
  /** Starting value of a field. */
  readonly value?: string;
  readonly extends?: string;
  readonly implements?: readonly string[];
  /** Members of an enum. */
  readonly members?: readonly string[];
  /** Project-relative file or folder named in the request. */
  readonly path?: string;
  /** "in this file" */
  readonly here?: boolean;
}

export interface PreparedRequest {
  /** What the interpreter should read. Equal to the input unless it asks to create something. */
  readonly text: string;
  readonly details: CreationDetails;
  /** Set when the request asks to fix compiler errors by place rather than by symbol. */
  readonly fix?: FixScope;
  /** Set when the request asks for ready-made code. */
  readonly recipe?: RecipeRequest;
}

const NOUN = "class|interface|enum|function|func|fn|method|field|property|member|attribute|variable";
const FIELD_NOUN = /\b(?:field|property|member|attribute|variable)\b/i;
const CREATES = /\b(?:creat\w*|mak(?:e|ing)|add|adding|writ(?:e|ing)|generate|build|new|declare|implement|put|give|needs?|want)\b/i;
const OTHER_REQUEST = /\b(?:renam\w*|delet\w*|remov\w*|find|where|explain|why|what|how|usages?|fix|tests?|optimi[sz]e)\b/i;
/** Words that continue the sentence after a name, a type or a value. */
const NEXT = "to|into|in|on|inside|under|for|that|which|extends|extending|implements|implementing|with|and|so";
const NAME = "[A-Za-z_$#][\\w$]*";
const EXTENSION = "(?:[cm]?[jt]s|[jt]sx)";

const CLOSERS: Record<string, string> = { "(": ")", "[": "]", "{": "}", "<": ">" };

/** Reads code from `start` until the sentence continues, a top-level `stop` character, or the end. */
function readCode(text: string, start: number, stop: string): number {
  const open: string[] = [];
  const next = new RegExp(`^\\s+(?:${NEXT})\\s`, "i");
  for (let i = start; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"' || c === "'" || c === "`") {
      const end = text.indexOf(c, i + 1);
      if (end < 0) return text.length;
      i = end;
    } else if (c === "=" && text[i + 1] === ">") i++;
    else if (open.length === 0 && (stop.includes(c) || next.test(text.slice(i)))) return i;
    else if (CLOSERS[c]) open.push(CLOSERS[c]);
    else if (c === open.at(-1)) open.pop();
  }
  return text.length;
}

export function prepareRequest(input: string): PreparedRequest {
  const verb = CREATES.exec(input);
  // "how do I make …" and "rename method x": some other request, whose exact words matter.
  if (!verb || OTHER_REQUEST.test(input.slice(0, verb.index)) || !new RegExp(`\\b(?:${NOUN})\\b`, "i").test(input)) return { text: input, details: {} };
  let text = input.trim().replace(/[.!?]+$/, "");
  const out: { -readonly [K in keyof CreationDetails]: CreationDetails[K] } = {};
  /** Removes `text[from, to)`, keeping the words around it apart. */
  const cut = (from: number, to: number) => {
    text = `${text.slice(0, from).trimEnd()} ${text.slice(to).trimStart()}`.trim();
  };

  // name(parameters): type
  const call = new RegExp(`(${NAME})\\s*\\(`).exec(text);
  // In "a field size = area(2)" the call belongs to the value.
  const typed = FIELD_NOUN.test(text) ? new RegExp(`(${NAME})(\\??)\\s*(:|=(?!=))\\s*`).exec(text) : null;
  if (call && !(typed && typed.index < call.index)) {
    const open = call.index + call[0].length;
    const close = readCode(text, open, ")");
    if (text[close] === ")") {
      out.name = call[1]!;
      out.parameters = text.slice(open, close).trim();
      let end = close + 1;
      const colon = /^\s*:\s*/.exec(text.slice(end));
      if (colon) {
        const from = end + colon[0].length;
        end = readCode(text, from, "");
        out.type = text.slice(from, end).trim();
      }
      cut(open - 1, end);
    }
  } else if (typed) {
    // name: type = value
    if (!new RegExp(`^(?:${NOUN})$`, "i").test(typed[1]!)) {
      out.name = typed[1]!;
      let at = typed.index + typed[0].length;
      let end = readCode(text, at, typed[3] === ":" ? "=" : "");
      if (typed[3] === ":") {
        out.type = text.slice(at, end).trim() + (typed[2] ? " | undefined" : "");
        if (text[end] === "=") {
          at = end + 1;
          end = readCode(text, at, "");
          out.value = text.slice(at, end).trim();
        }
      } else out.value = text.slice(at, end).trim();
      cut(typed.index + typed[1]!.length, end);
    }
  }

  const here = /\s+(?:in|into|to|inside)\s+(?:this|the current)\s+file\b/i.exec(text);
  if (here) {
    out.here = true;
    cut(here.index, here.index + here[0].length);
  }
  const path = new RegExp(
    `\\s+(?:in|into|inside|to|under|at)\\s+(?:the\\s+)?(?:(?:file|folder|directory)\\s+)?((?:\\.\\/)?(?:[\\w.@-]+[\\\\/])+[\\w.@-]*|[\\w-][\\w.-]*\\.${EXTENSION})(?:\\s+(?:file|folder|directory))?(?=[\\s,]|$)`,
    "i",
  ).exec(text);
  if (path) {
    out.path = path[1]!.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
    cut(path.index, path.index + path[0].length);
  }
  if (/\benum\b/i.test(text)) {
    const list = /\s*(?::|\s(?:with|of|containing))\s*(?:the\s+)?(?:(?:values|members|options|cases)\b\s*:?\s*)?([A-Za-z_$][\w$]*(?:\s*(?:,\s*and\b|,|\band\b)\s*[A-Za-z_$][\w$]*)*)$/i.exec(text);
    if (out.parameters) {
      out.members = out.parameters.split(/\s*,\s*/).filter(Boolean);
      delete out.parameters;
    } else if (list) {
      out.members = list[1]!.split(/\s*(?:,\s*and\b|,|\band\b)\s*/).filter(Boolean);
      cut(list.index, text.length);
    }
  }
  if (/\b(?:class|interface)\b/i.test(text)) {
    const base = new RegExp(`\\s+(?:that\\s+|which\\s+)?(?:extends|extending|inherits\\s+from|inheriting\\s+from)\\s+(?:the\\s+)?(${NAME}(?:\\.${NAME})*)(?:\\s+class\\b)?`, "i").exec(text);
    if (base) {
      out.extends = base[1]!;
      cut(base.index, base.index + base[0].length);
    }
    const contracts = /\s+(?:and\s+)?(?:(?:that|which)\s+)?(?:implements|implementing)\s+(?:the\s+)?([A-Z][\w$]*(?:\s*(?:,|and)\s*[A-Z][\w$]*)*)(?:\s+interface\b)?/.exec(text);
    if (contracts) {
      out.implements = contracts[1]!.split(/\s*,\s*|\s+and\s+/);
      cut(contracts.index, contracts.index + contracts[0].length);
    }
  }

  // "a method reload to Player" → "a method called reload to Player"
  const plain = new RegExp(`(?<!\\b(?:this|the|that|my|its)\\s+)\\b(${NOUN})\\s+(?!(?:${NEXT}|called|named|from|of|as|is|using|where|when)\\b)(${NAME})(?=\\s+(?:${NEXT})\\b|\\s*,|$)`, "i").exec(text);
  if (plain) {
    out.name ??= plain[2]!;
    text = `${text.slice(0, plain.index)}${plain[1]} called ${plain[2]}${text.slice(plain.index + plain[0].length)}`;
  }
  return { text, details: out };
}

// ---- several changes in one request ----

const MEMBER = "(?:method|field|property|member|attribute)";
const PLURALS: Readonly<Record<string, string>> = { methods: "method", fields: "field", properties: "property", members: "member", attributes: "attribute", functions: "function" };
const PLURAL = Object.keys(PLURALS).join("|");
/** Start of a further change: with its own verb, or carried on ("… and a field x"). */
const NEW_VERB = /^(?:\s*[,;]\s*(?:(?:and\s+)?(?:then\s+)?(?:also\s+)?)|\s+(?:and|then)\s+(?:then\s+)?(?:also\s+)?)(?=(?:create|add|make|write|give|generate)\s)/i;
const CARRIED_ON = new RegExp(`^(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s+(?:with|having)\\s+)(?=(?:an?|another)\\s+(?:[\\w$]+\\s+)?(?:${NOUN})\\b|(?:the\\s+)?(?:${PLURAL})\\b)`, "i");
const DESCRIBES = /\b(?:that|which|for|so)\b(?!\s+(?:extends|implements|inherits))/i;
const TARGET = /\s+(?:to|on|in|into)\s+(?:the\s+)?([A-Za-z_$][\w$.]*)(?:\s+(?:class|interface))?$/i;
const GIVEN = /^give\s+(?:the\s+)?(?!(?:it|class|interface|me|us)\b)([A-Za-z_$][\w$.]*)\s+(?:class\s+)?an?\s/i;
const THE_NEW_ONE = /\s+(?:to|on|in|into)\s+(?:it|them|(?:the|that|this)\s+(?:new\s+|same\s+)?(?:class|interface))$/i;

/** The same text with code in brackets and quotes blanked out, position for position. */
function outlineOf(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; ) {
    const c = text[i]!;
    let end = i + 1;
    if (c === '"' || c === "`" || (c === "'" && !/\w/.test(text[i - 1] ?? ""))) end = (text.indexOf(c, i + 1) + 1) || i + 1;
    else if (CLOSERS[c]) {
      const close = readBracket(text, i);
      if (close > 0) end = close + 1;
    }
    out += end - i > 1 ? "_".repeat(end - i) : c;
    i = end;
  }
  return out;
}

/** Index of the bracket that closes the one at `start`, or -1. */
function readBracket(text: string, start: number): number {
  const open: string[] = [];
  for (let i = start; i < text.length; i++) {
    const c = text[i]!;
    if (c === "=" && text[i + 1] === ">") i++;
    else if (CLOSERS[c]) open.push(CLOSERS[c]);
    else if (c === open.at(-1) && (open.pop(), open.length === 0)) return i;
  }
  return -1;
}

function clausesOf(text: string): string[] {
  const outline = outlineOf(text);
  const out: string[] = [];
  let start = 0;
  for (let i = 1; i < text.length; i++) {
    const rest = outline.slice(i);
    // After "that …" the words describe behaviour, so only a new verb starts a new change.
    const cut = NEW_VERB.exec(rest) ?? (DESCRIBES.test(outline.slice(start, i)) ? null : CARRIED_ON.exec(rest));
    if (!cut || cut[0].length === 0) continue;
    out.push(text.slice(start, i));
    start = i + cut[0].length;
    i = start;
  }
  return [...out, text.slice(start)].map((c) => c.trim()).filter(Boolean);
}

/** "methods a() and b() to X" → one clause each. */
function expandPlural(clause: string): string[] {
  const head = new RegExp(`^(?:(?:add|create|give|make|write)\\s+)?(?:the\\s+)?(${PLURAL})\\s*:?\\s+`, "i").exec(clause);
  if (!head) return [clause];
  const noun = PLURALS[head[1]!.toLowerCase()]!;
  let body = clause.slice(head[0].length);
  const tail = TARGET.exec(outlineOf(body)) ?? THE_NEW_ONE.exec(outlineOf(body));
  const suffix = tail ? body.slice(tail.index) : "";
  if (tail) body = body.slice(0, tail.index);
  const outline = outlineOf(body);
  const items: string[] = [];
  let start = 0;
  for (const m of outline.matchAll(/\s*(?:,\s*and\b|,|\band\b)\s*/g)) {
    items.push(body.slice(start, m.index));
    start = m.index + m[0].length;
  }
  items.push(body.slice(start));
  return items.filter((item) => item.trim()).map((item) => `add a ${noun} ${item.trim()}${suffix}`);
}

/**
 * Splits "create a class X with a field a: number and a method b()" into one request per change,
 * each complete on its own. Returns a single request when it is one, or when unsure.
 */
export function prepareRequests(input: string): readonly PreparedRequest[] {
  const fix = readFix(input);
  if (fix) return [{ text: "fix the error", details: {}, fix }];
  const recipes = readRecipes(input);
  if (recipes) return recipes.map((recipe) => ({ text: `create a function called ${recipe.name ?? recipe.id}`, details: {}, recipe }));
  const single = [prepareRequest(input)];
  const text = input.trim().replace(/[.!?]+$/, "");
  const verb = CREATES.exec(text);
  if (!verb || OTHER_REQUEST.test(text.slice(0, verb.index))) return single;
  const clauses = clausesOf(text).flatMap(expandPlural);
  if (clauses.length < 2) return single;

  const isMember = (c: string) => new RegExp(`\\b${MEMBER}\\b`, "i").test(outlineOf(c));
  const explicit = clauses.map((c) => (isMember(c) && !THE_NEW_ONE.test(outlineOf(c)) ? (GIVEN.exec(c)?.[1] ?? TARGET.exec(outlineOf(c))?.[1]) : undefined));
  const out: PreparedRequest[] = [];
  let created: { readonly name: string; readonly index: number } | undefined;
  let target: string | undefined;
  for (const [i, clause] of clauses.entries()) {
    let c = CREATES.test(clause.split(/\s/, 1)[0] ?? "") || (i === 0 && CREATES.test(clause)) ? clause : `add ${clause}`;
    if (!new RegExp(`\\b(?:${NOUN})\\b`, "i").test(outlineOf(c))) return single;
    if (isMember(c)) {
      const owner = created?.name ?? target ?? explicit.slice(i).find(Boolean);
      const own = THE_NEW_ONE.exec(outlineOf(c));
      if (own && owner) c = `${c.slice(0, own.index)} to ${owner}`;
      else if (/^give\s+(?:it|the\s+(?:class|interface))\s/i.test(c) && owner) c = c.replace(/^give\s+(?:it|the\s+(?:class|interface))\s/i, `give ${owner} `);
      else if (!explicit[i] && !/^give\s/i.test(c)) {
        // A path at the end belongs to the class being created, not to the member.
        if (!owner) return single;
        c = `${c} to ${owner}`;
      }
      target = explicit[i] ?? target;
    }
    const prepared = prepareRequest(c);
    if (/\b(?:class|interface)\b/i.test(c) && !isMember(c)) {
      const name = prepared.details.name ?? /\b(?:called|named)\s+([\w$]+)/i.exec(prepared.text)?.[1] ?? /\ban?\s+(?:new\s+)?([\w$]+)\s+(?:class|interface)\b/i.exec(prepared.text)?.[1];
      if (!name) return single;
      created = { name, index: out.length };
    }
    const { path, here, ...details } = prepared.details;
    const owner = created && isMember(c) ? out[created.index] : undefined;
    if (created && owner && (path || here) && !owner.details.path) {
      out[created.index] = { ...owner, details: { ...owner.details, ...(path ? { path } : {}), ...(here ? { here } : {}) } };
      out.push({ text: prepared.text, details });
    } else out.push(prepared);
  }
  return out;
}
