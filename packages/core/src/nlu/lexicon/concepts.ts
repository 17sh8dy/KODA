/**
 * Concept lexicon (authored knowledge, ADR 0001). Words are lemmas; `phrases` are multi-word
 * expressions matched before single words. A word may map to several concepts.
 *
 * Concepts describe *what kind of request* a word signals; operations are recognized by
 * combinations of concepts (signatures.ts), not by sentence patterns.
 */
export interface ConceptDefinition {
  readonly id: string;
  readonly parent?: string;
  readonly words: readonly string[];
  readonly phrases?: readonly string[];
}

export const CONCEPTS: readonly ConceptDefinition[] = [
  // Question words
  { id: "QUESTION", words: [] },
  { id: "WHAT", parent: "QUESTION", words: ["what"] },
  { id: "HOW", parent: "QUESTION", words: ["how"] },
  { id: "WHY", parent: "QUESTION", words: ["why"], phrases: ["how come"] },
  { id: "WHERE", parent: "QUESTION", words: ["where"] },
  { id: "WHO", parent: "QUESTION", words: ["who", "whom"] },
  { id: "WHICH", parent: "QUESTION", words: ["which"] },

  // Actions
  {
    id: "CREATE",
    words: ["create", "make", "write", "generate", "build", "implement", "add", "need", "want", "give", "put", "introduce", "scaffold"],
    phrases: ["set up", "come up with"],
  },
  { id: "IMPLEMENT", parent: "CREATE", words: ["implement"] },
  { id: "FIND", words: ["find", "search", "show", "list", "display", "get"], phrases: ["look for", "look up", "show me"] },
  { id: "GOTO", words: ["go", "jump", "navigate", "open", "locate"], phrases: ["take me to", "go to", "jump to", "bring me to"] },
  { id: "USE", words: ["use", "usage", "reference", "refer", "call", "caller", "invoke", "invocation", "referenced"] },
  { id: "DEFINE", words: ["definition", "define", "declare", "declaration", "source", "live"] },
  /** Added by clause analysis for identifier-like tokens (a symbol is being talked about). */
  { id: "IDENT", words: [] },
  {
    id: "EXPLAIN",
    words: ["explain", "describe", "summarize", "summarise", "understand", "mean", "meaning", "purpose", "overview", "explanation"],
    phrases: ["walk through", "walk me through", "tell me about", "help me understand"],
  },
  { id: "DO", words: ["do"] },
  { id: "WORK", words: ["work"] },
  {
    id: "ERROR",
    words: [
      "error", "bug", "warning", "problem", "issue", "mistake", "wrong", "broken", "fail", "failure", "crash",
      "exception", "complain", "diagnostic", "cause",
    ],
    phrases: ["type error", "compile error", "compiler error", "not work"],
  },
  { id: "FIX", words: ["fix", "repair", "correct", "resolve", "solve", "debug", "patch"], phrases: ["make the build pass"] },
  { id: "RENAME", words: ["rename"], phrases: ["change the name", "change name"] },
  { id: "NAME", words: ["name"] },
  { id: "INSTEAD", words: ["instead"] },
  { id: "CHANGE", words: ["change", "modify", "alter", "edit", "tweak", "refactor"] },
  {
    id: "OPTIMIZE",
    words: [
      "optimize", "optimise", "optimization", "optimisation", "faster", "fast", "quicker", "slow", "slower", "efficient",
      "efficiency", "performance", "perf", "laggy", "lag", "sluggish",
    ],
    phrases: ["speed up", "memory usage", "reduce memory", "use less memory"],
  },
  { id: "IMPROVE", words: ["improve", "better", "enhance", "nicer", "cleaner"] },
  { id: "TEST", words: ["test", "spec", "coverage", "testing"], phrases: ["unit test", "test suite", "test case"] },
  {
    id: "REMOVE",
    words: ["delete", "remove", "erase", "drop", "kill", "eliminate", "purge"],
    phrases: ["get rid of", "take out", "rip out"],
  },

  // Things code is made of (kinds)
  { id: "CODE_UNIT", words: [] },
  { id: "FUNCTION", parent: "CODE_UNIT", words: ["function", "func", "fn", "helper", "utility", "routine", "procedure", "lambda"] },
  { id: "METHOD", parent: "CODE_UNIT", words: ["method"] },
  { id: "CLASS", parent: "CODE_UNIT", words: ["class", "struct"], phrases: ["object type"] },
  { id: "INTERFACE", parent: "CODE_UNIT", words: ["interface"] },
  { id: "ENUM", parent: "CODE_UNIT", words: ["enum", "enumeration"] },
  { id: "FIELD", parent: "CODE_UNIT", words: ["field", "property", "attribute", "member", "variable", "prop", "var"] },
  { id: "FILE", parent: "CODE_UNIT", words: ["file", "module"] },
  { id: "CODE", parent: "CODE_UNIT", words: ["code", "logic", "line", "loop", "snippet", "implementation", "build", "compiler", "typescript"] },
  { id: "FEATURE", words: ["system", "feature", "mechanic", "mechanism", "support", "functionality", "ability"] },

  // Requests Koda does not handle (code-adjacent operations)
  {
    id: "OUT_OF_SCOPE",
    words: ["deploy", "push", "commit", "install", "uninstall", "upgrade", "publish", "release", "rebase", "ship", "download"],
    phrases: ["pull request"],
  },
];
