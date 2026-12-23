/**
 * How each operation is expressed, as combinations of concepts (ADR 0008). A pattern matches when
 * all of `all` are present and none of `none`; an operation's score is its best matching weight.
 *
 * The pseudo-operation "unsupported" recognizes code-adjacent requests Koda must refuse.
 */
export interface SignaturePattern {
  readonly all: readonly string[];
  readonly none?: readonly string[];
  readonly weight: number;
}

export interface OperationSignature {
  readonly operation: string;
  /** Short verb phrase used in clarification questions ("create a class"). */
  readonly phrase: string;
  readonly patterns: readonly SignaturePattern[];
  /** Kind of the object this operation creates, used to find a name next to that noun. */
  readonly objectKind?: string;
  /** Symbol kinds acceptable as the `target` slot (default: any). */
  readonly targetKinds?: readonly string[];
  /** Do not extract a target from the text (the whole request is the purpose). */
  readonly ignoreTarget?: boolean;
}

export const SIGNATURES: readonly OperationSignature[] = [
  {
    operation: "create_function",
    phrase: "create a function",
    objectKind: "FUNCTION",
    patterns: [
      { all: ["CREATE", "FUNCTION"], none: ["TEST"], weight: 1 },
      { all: ["FUNCTION"], none: ["TEST", "USE", "DEFINE", "EXPLAIN", "ERROR", "FIX", "OPTIMIZE", "WHERE"], weight: 0.5 },
    ],
  },
  {
    operation: "create_class",
    phrase: "create a class",
    objectKind: "CLASS",
    patterns: [
      { all: ["CREATE", "CLASS"], none: ["TEST", "METHOD", "FIELD"], weight: 1 },
      { all: ["CLASS"], none: ["TEST", "USE", "DEFINE", "EXPLAIN", "ERROR", "FIX", "OPTIMIZE", "WHERE", "RENAME"], weight: 0.45 },
    ],
  },
  {
    operation: "create_interface",
    phrase: "create an interface",
    objectKind: "INTERFACE",
    patterns: [{ all: ["CREATE", "INTERFACE"], none: ["TEST", "METHOD", "FIELD", "CLASS", "IMPLEMENT"], weight: 1 }],
  },
  {
    operation: "create_enum",
    phrase: "create an enum",
    objectKind: "ENUM",
    patterns: [{ all: ["CREATE", "ENUM"], none: ["TEST", "METHOD", "FIELD", "CLASS", "IMPLEMENT"], weight: 1 }],
  },
  {
    operation: "add_method",
    phrase: "add a method",
    objectKind: "METHOD",
    targetKinds: ["class", "interface"],
    patterns: [
      { all: ["CREATE", "METHOD"], none: ["TEST"], weight: 0.95 },
      { all: ["METHOD"], none: ["TEST", "USE", "DEFINE", "EXPLAIN", "ERROR", "FIX", "OPTIMIZE", "WHERE", "RENAME", "GOTO"], weight: 0.45 },
    ],
  },
  {
    operation: "add_field",
    phrase: "add a field",
    objectKind: "FIELD",
    targetKinds: ["class", "interface"],
    patterns: [
      { all: ["CREATE", "FIELD"], none: ["TEST"], weight: 1 },
      { all: ["FIELD"], none: ["TEST", "USE", "DEFINE", "EXPLAIN", "ERROR", "FIX", "OPTIMIZE", "WHERE", "RENAME"], weight: 0.45 },
    ],
  },
  {
    operation: "add_feature",
    phrase: "add a feature",
    ignoreTarget: true,
    patterns: [
      { all: ["CREATE", "FEATURE"], none: ["TEST"], weight: 1 },
      { all: ["IMPLEMENT"], none: ["TEST"], weight: 0.7 },
      { all: ["FEATURE"], none: ["EXPLAIN", "HOW", "TEST", "ERROR", "FIX"], weight: 0.5 },
    ],
  },
  {
    operation: "find_usages",
    phrase: "find its usages",
    patterns: [
      { all: ["USE"], none: ["OPTIMIZE", "INSTEAD"], weight: 0.9 },
      { all: ["FIND", "USE"], none: ["OPTIMIZE"], weight: 1 },
      { all: ["WHERE", "USE"], weight: 1 },
      { all: ["WHO", "USE"], weight: 1 },
    ],
  },
  {
    operation: "find_definition",
    phrase: "go to its definition",
    patterns: [
      { all: ["DEFINE"], none: ["USE", "EXPLAIN"], weight: 1 },
      { all: ["GOTO"], none: ["USE"], weight: 0.95 },
      { all: ["WHICH", "FILE"], none: ["USE"], weight: 0.8 },
      { all: ["WHERE", "CODE_UNIT"], none: ["USE", "ERROR", "CREATE"], weight: 0.85 },
      { all: ["WHERE", "IDENT"], none: ["USE", "ERROR", "CREATE"], weight: 0.85 },
      { all: ["WHERE"], none: ["USE", "ERROR"], weight: 0.6 },
      { all: ["FIND"], none: ["USE", "ERROR", "TEST"], weight: 0.45 },
    ],
  },
  {
    operation: "explain_code",
    phrase: "explain the code",
    patterns: [
      { all: ["EXPLAIN"], none: ["ERROR"], weight: 1 },
      { all: ["HOW", "WORK"], none: ["ERROR"], weight: 0.9 },
      { all: ["WHAT", "DO"], none: ["ERROR"], weight: 0.85 },
      { all: ["HOW", "DO"], none: ["ERROR", "OPTIMIZE"], weight: 0.75 },
    ],
  },
  {
    operation: "explain_error",
    phrase: "explain the error",
    patterns: [
      { all: ["EXPLAIN", "ERROR"], weight: 1 },
      { all: ["WHY", "ERROR"], weight: 1 },
      { all: ["WHAT", "ERROR"], none: ["FIX"], weight: 1 },
      { all: ["WHY"], none: ["FIX"], weight: 0.7 },
    ],
  },
  {
    operation: "fix_error",
    phrase: "fix the error",
    patterns: [
      { all: ["FIX"], weight: 1 },
      { all: ["ERROR"], none: ["EXPLAIN", "WHY", "WHAT", "HOW"], weight: 0.5 },
    ],
  },
  {
    operation: "rename_symbol",
    phrase: "rename it",
    patterns: [
      { all: ["RENAME"], weight: 1 },
      { all: ["CHANGE", "NAME"], weight: 1 },
      { all: ["USE", "INSTEAD"], weight: 0.85 },
    ],
  },
  {
    operation: "optimize_performance",
    phrase: "make it faster",
    patterns: [
      { all: ["OPTIMIZE"], weight: 1 },
      { all: ["IMPROVE"], none: ["NAME"], weight: 0.4 },
    ],
  },
  { operation: "generate_tests", phrase: "write tests", patterns: [{ all: ["TEST"], weight: 1 }] },
  { operation: "delete_symbol", phrase: "delete it", patterns: [{ all: ["REMOVE"], none: ["CREATE"], weight: 1 }] },
  { operation: "unsupported", phrase: "do something outside code", patterns: [{ all: ["OUT_OF_SCOPE"], weight: 1 }] },
];
