/**
 * Deterministic code explanations (ADR 0010). Every sentence is generated from one field of
 * SymbolFacts — nothing is inferred beyond what the compiler reported.
 */
import type { SymbolFacts } from "./types.js";

export interface Explanation {
  readonly title: string;
  readonly lines: readonly string[];
}

const list = (items: readonly string[], max = 8): string => {
  const shown = items.slice(0, max).map((s) => `\`${s}\``);
  const more = items.length > max ? ` and ${items.length - max} more` : "";
  if (shown.length <= 1) return shown.join("") + more;
  return `${shown.slice(0, -1).join(", ")}${more ? "," : " and"} ${shown.at(-1)}${more}`;
};

const KIND_WORDS: Record<string, string> = {
  class: "a class",
  interface: "an interface",
  function: "a function",
  method: "a method",
  field: "a field",
  variable: "a variable",
  type: "a type",
  file: "a file",
};

export function explainSymbol(f: SymbolFacts): Explanation {
  const lines: string[] = [];
  const container = f.qualifiedName.includes(".") ? f.qualifiedName.split(".").slice(0, -1).join(".") : undefined;
  const where = `${f.location.file}:${f.location.line}`;
  lines.push(
    `\`${f.qualifiedName}\` is ${KIND_WORDS[f.kind] ?? f.kind}${container ? ` of \`${container}\`` : ""}${f.exported && !container ? ", exported" : ""} (${where}).`,
  );
  if (f.doc) lines.push(`Its documentation says: "${f.doc}"`);

  if (f.kind === "function" || f.kind === "method") {
    const params = f.parameters.map((p) => `${p.name}${p.optional ? "?" : ""}: ${p.type}`);
    lines.push(
      `${f.isAsync ? "It is async. It" : "It"} takes ${params.length === 0 ? "no parameters" : params.join(", ")} and returns ${f.returnType ?? "nothing known"}.`,
    );
    lines.push(f.calls.length > 0 ? `It calls ${list(f.calls)}.` : "It calls no other symbols of this project.");
    if (f.writes.length > 0) lines.push(`It changes ${list(f.writes)}.`);
  } else if (f.kind === "field" || f.kind === "variable" || f.kind === "type") {
    if (f.signature) lines.push(`Its type is \`${f.signature}\`.`);
  } else if (f.kind === "class" || f.kind === "interface") {
    if (f.extends.length > 0) lines.push(`It extends ${list(f.extends)}.`);
    if (f.implements.length > 0) lines.push(`It implements ${list(f.implements)}.`);
    lines.push(f.members.length > 0 ? `It has ${f.members.length} member${f.members.length === 1 ? "" : "s"}: ${list(f.members, 12)}.` : "It has no members.");
  }

  if (f.kind !== "class" && f.kind !== "interface" && f.kind !== "field" && f.kind !== "variable" && f.kind !== "type") {
    lines.push(f.callers.length > 0 ? `It is called by ${list(f.callers)}.` : "Nothing in this project calls it.");
  } else if (f.kind === "class" && f.callers.length > 0) {
    lines.push(`It is constructed in ${list(f.callers)}.`);
  }
  return { title: f.qualifiedName, lines };
}
