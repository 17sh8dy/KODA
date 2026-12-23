/**
 * The user's own saved code (ADR 0017): what a snippet is, and how requests about snippets are
 * read. "add enemy" is only a snippet request when a snippet of that name exists.
 */
export interface SnippetImport {
  readonly module: string;
  readonly kind: "default" | "namespace" | "named";
  /** Name in the module, for named imports. */
  readonly name?: string;
  /** Name used in the code. */
  readonly local: string;
  readonly typeOnly?: boolean;
}

export interface Snippet {
  readonly name: string;
  readonly code: string;
  /** Extension of the file it came from: .ts, .tsx, .js, … */
  readonly extension: string;
  /** Declarations go at the end of a file, members into a class, statements to the cursor. */
  readonly kind: "declarations" | "members" | "statements";
  /** What "called X" renames. */
  readonly main?: string;
  readonly exported?: boolean;
  /** Imports from packages. Code from the project itself is not included. */
  readonly imports: readonly SnippetImport[];
  /** Indentation it was written with. */
  readonly indent: string;
}

export type SnippetRequest =
  | { readonly action: "save"; readonly name?: string; readonly symbol?: string; readonly replace?: boolean }
  | { readonly action: "add"; readonly name: string; readonly as?: string; readonly to?: string; readonly path?: string; readonly here?: boolean }
  | { readonly action: "delete"; readonly name: string }
  | { readonly action: "list" };

const NAME = "[A-Za-z][\\w-]*(?: [\\w-]+){0,3}?";
const POLITE = /^(?:(?:please|can you|could you)\s+)+/i;
const SAVE = new RegExp(`^(save|store|remember|keep|replace|update)\\s+(.+?)\\s+(?:as|in|to)\\s+(?:a\\s+|my\\s+|the\\s+)?(?:new\\s+)?snippet(?:\\s+(?:(?:called|named)\\s+)?["']?(${NAME})["']?)?$`, "i");
const REPLACE = new RegExp(`^(?:replace|update|overwrite)\\s+(?:the\\s+|my\\s+)?snippet\\s+["']?(${NAME})["']?\\s+with\\s+(.+)$`, "i");
const REMOVE = new RegExp(`^(?:delete|remove|forget)\\s+(?:the\\s+|my\\s+)?(?:snippet\\s+(?:(?:called|named)\\s+)?["']?(${NAME})["']?|["']?(${NAME})["']?\\s+snippet)$`, "i");
const LIST = /^(?:(?:list|show|see|open)(?:\s+me)?\s+)?(?:all\s+)?(?:my\s+|the\s+|saved\s+)*snippets$|^(?:what|which)\s+snippets\s+(?:do i have|are there|did i save)$/i;
const ADD = /^(?:add|insert|use|paste|create|make|put)\s+/i;
const HERE = /\s+(?:in|into|to|inside)\s+(?:this|the current)\s+file\b|\s+here$/i;
const PATH = /\s+(?:in|into|to)\s+(?:the\s+)?(?:file\s+)?((?:\.\/)?(?:[\w.@-]+[\\/])*[\w.@-]+\.(?:[cm]?[jt]s|[jt]sx))$/i;
const AS = /\s+(?:called|named|as)\s+([A-Za-z_$][\w$]*)$/i;
const TO = /\s+(?:to|into|in)\s+(?:the\s+)?(?:class\s+)?([A-Za-z_$][\w$]*)(?:\s+class)?$/;
const THIS = /^(?:this|that|it|(?:the\s+|my\s+)?(?:selection|selected\s+\w+)|this\s+(?:code|selection|function|method|class|interface|type|enum|variable|component|piece|part))$/i;
/** Words that start an ordinary request, so "add method …" keeps its meaning. */
const RESERVED = /^(?:a|an|the|this|it|class|interface|enum|type|function|method|field|property|member|variable|constructor|test|tests|import|imports|snippet|snippets|file)\b/i;

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Why a name can't be used for a snippet, or undefined when it can. */
export function snippetNameProblem(name: string): string | undefined {
  if (name.length > 40) return "The name is too long. Use up to 40 characters.";
  return RESERVED.test(name) ? `"${name}" would be confused with other requests. Pick another name.` : undefined;
}

export function readSnippetRequest(input: string, names: readonly string[]): SnippetRequest | undefined {
  const text = input.trim().replace(/(?:\s+please)?[.!?]*$/i, "").replace(POLITE, "");
  if (LIST.test(text)) return { action: "list" };

  const target = (what: string) => (THIS.test(what) ? {} : { symbol: what.replace(/^(?:the\s+)?(?:(?:function|class|method|interface|enum|type)\s+)?/i, "") });
  const replace = REPLACE.exec(text);
  if (replace) return { action: "save", name: replace[1]!, replace: true, ...target(replace[2]!) };
  const save = SAVE.exec(text);
  if (save) return { action: "save", ...(save[3] ? { name: save[3] } : {}), ...target(save[2]!) };
  const remove = REMOVE.exec(text);
  if (remove) return { action: "delete", name: (remove[1] ?? remove[2])! };

  const add = ADD.exec(text);
  if (!add) return undefined;
  let rest = text.slice(add[0].length);
  const more: { as?: string; to?: string; path?: string; here?: boolean } = {};
  const take = (pattern: RegExp, use: (value: string) => void) => {
    const found = pattern.exec(rest);
    if (!found) return;
    use(found[1] ?? "");
    rest = (rest.slice(0, found.index) + rest.slice(found.index + found[0].length)).trim();
  };
  /** `any`: also a name that isn't saved, when the word "snippet" makes the meaning clear. */
  const known = (any = false) => {
    const name = rest.replace(/^(?:a|an|the|my|another)\s+/i, "").replace(/^snippet\s+(?:(?:called|named)\s+)?|\s+snippet$/i, "").replace(/^["']|["']$/g, "");
    const match = names.find((n) => same(n, name));
    return match ?? (any && /\bsnippet\b/i.test(rest) && new RegExp(`^${NAME}$`).test(name) ? name : undefined);
  };
  // The bare name first: a snippet may be called "move to start".
  let name = known();
  if (!name) take(HERE, () => (more.here = true));
  if (!name) take(PATH, (path) => (more.path = path.replace(/\\/g, "/").replace(/^\.\//, "")));
  if (!name) name = known();
  if (!name) take(AS, (as) => (more.as = as));
  if (!name) name = known();
  if (!name) take(TO, (to) => (more.to = to));
  if (!name && !more.as) take(AS, (as) => (more.as = as));
  name ??= known(true);
  return name ? { action: "add", name, ...more } : undefined;
}

/** Reads stored snippets, or returns undefined when the text is not a snippet file. */
export function parseSnippets(text: string): Snippet[] | undefined {
  try {
    const data = JSON.parse(text) as { snippets?: unknown };
    if (!Array.isArray(data.snippets)) return undefined;
    const valid = (s: Partial<Snippet> | null): s is Snippet =>
      typeof s === "object" && s !== null && typeof s.name === "string" && typeof s.code === "string" && typeof s.extension === "string" && typeof s.indent === "string" &&
      (s.kind === "declarations" || s.kind === "members" || s.kind === "statements") && Array.isArray(s.imports);
    // One damaged entry must not be dropped silently at the next save.
    return (data.snippets as Partial<Snippet>[]).every(valid) ? (data.snippets as Snippet[]) : undefined;
  } catch {
    return undefined;
  }
}

export const writeSnippets = (snippets: readonly Snippet[]): string => `${JSON.stringify({ version: 1, snippets }, null, 2)}\n`;
