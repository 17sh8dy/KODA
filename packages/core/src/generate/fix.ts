/**
 * Reads which compiler errors a fix request is about ("fix this error", "fix all errors in this
 * file", "fix the error in src/a.ts:12 by: Change spelling to 'load'"). Purely textual.
 */
export interface FixScope {
  /**
   * `here`: the error at the cursor. `file` and `project`: every error with one clear fix.
   * `at`: the error on a named line. `symbol`: the errors inside a declaration.
   */
  readonly where: "here" | "file" | "project" | "at" | "symbol";
  readonly kinds?: "imports" | "spelling";
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
  /** One of the fixes KODA offered before. */
  readonly choice?: string;
}

const START = /^(?:(?:please|can you|could you|would you|will you|help me)\s+)*(?:to\s+)?(fix|repair|correct|solve|resolve|add)\s+/i;
const PROBLEM = "(?:compiler\\s+|type\\s+|typescript\\s+|ts\\s+)?(?:errors?|problems?|issues?|bugs?|mistakes?|warnings?)";
const IN_FILE = "(?:\\s+(?:in|of|inside)\\s+(?:this|the|the current|my)\\s+file)";
const IN_PROJECT = "(?:\\s+(?:in|of|across)\\s+(?:this|the|my)\\s+(?:whole\\s+|entire\\s+)?(?:project|workspace|codebase|repo|repository)|\\s+everywhere)";
const HERE = "(?:\\s+(?:here|on this line|at the cursor|at my cursor))";

const AT = new RegExp(`^(?:the\\s+|this\\s+)?${PROBLEM}\\s+(?:at|in|on)\\s+(\\S+?):(\\d+)(?::(\\d+))?(?:\\s+by:?\\s+(.+))?$`, "i");
const ONE = new RegExp(`^(?:(?:this|that|the)\\s+${PROBLEM}${HERE}?|this|that|it|this line)$`, "i");
const MANY = new RegExp(`^(?:(?:all|every|each)(?:\\s+of)?\\s+)?(?:the\\s+|these\\s+|my\\s+)?${PROBLEM}(${IN_FILE})?(${IN_PROJECT})?$`, "i");
const FILE = /^(?:this|the current) file$/i;
const KIND = new RegExp(`^(?:(all|every)\\s+)?(?:the\\s+|this\\s+|my\\s+|a\\s+)?(?:(missing\\s+imports?)|(typos?|misspellings?|misspelled\\s+names?|spelling(?:\\s+(?:errors?|mistakes?))?))(${HERE})?(${IN_FILE})?(${IN_PROJECT})?$`, "i");

/** The errors a request asks to fix, or undefined when it is something else (or names a symbol). */
export function readFix(input: string): FixScope | undefined {
  const text = input.trim().replace(/(?:\s+please)?[.!?]*$/i, "");
  const start = START.exec(text);
  if (!start) return undefined;
  const rest = text.slice(start[0].length).trim();

  const kind = KIND.exec(rest);
  if (kind) {
    const kinds = kind[2] ? "imports" : "spelling";
    const many = kind[1] || /s$/i.test(kind[2] ?? kind[3] ?? "") || kind[5];
    return { where: kind[6] ? "project" : many && !kind[4] ? "file" : "here", kinds };
  }
  if (/^add$/i.test(start[1]!)) return undefined;

  // The choice is quoted back exactly, so it is read from the untouched input.
  const at = AT.exec(input.trim().slice(start[0].length).trim()) ?? AT.exec(rest);
  if (at) {
    return {
      where: "at",
      file: at[1]!.replace(/\\/g, "/").replace(/^\.\//, ""),
      line: Number(at[2]),
      ...(at[3] ? { column: Number(at[3]) } : {}),
      ...(at[4] ? { choice: at[4].trim() } : {}),
    };
  }
  if (ONE.test(rest) && !/(?:errors|problems|issues|bugs|mistakes|warnings)\b/i.test(rest)) return { where: "here" };
  if (FILE.test(rest)) return { where: "file" };
  const many = MANY.exec(rest);
  if (many) return { where: many[2] ? "project" : "file" };
  return undefined;
}

/** The request that picks `choice` for the error at a place. Read back by `readFix`. */
export const fixRequestText = (at: { readonly file: string; readonly line: number; readonly column: number }, choice?: string): string =>
  `fix the error at ${at.file}:${at.line}:${at.column}${choice ? ` by: ${choice}` : ""}`;
