/**
 * Real-word errors: correctly spelled words used in place of another ("find were it is used").
 * Edit distance cannot catch these; each rule fixes one confusion in a narrow, checkable context.
 */
export interface ConfusionRule {
  readonly word: string;
  readonly to: string;
  /** Apply when the previous word is one of these (or the word starts the clause, if `initial`). */
  readonly after?: readonly string[];
  readonly initial?: boolean;
  /** ...and the next word is one of these. */
  readonly before?: readonly string[];
}

const SUBJECT_STARTS = ["is", "are", "was", "does", "do", "did", "the", "this", "it", "its", "my", "our", "your", "a", "an", "i", "we", "you", "they", "that"];

export const CONFUSION_RULES: readonly ConfusionRule[] = [
  { word: "were", to: "where", initial: true, after: ["find", "see", "show", "know", "check", "tell", "look", "out", "me", "from", "and"], before: SUBJECT_STARTS },
  { word: "wear", to: "where", initial: true, after: ["find", "see", "show", "know", "check", "tell", "look", "me"], before: SUBJECT_STARTS },
  { word: "then", to: "than", after: ["faster", "slower", "better", "worse", "more", "less", "bigger", "smaller", "quicker", "rather"] },
];

/** Returns the replacement for the token at `index` (by lowercase norms), if a rule applies. */
export function applyConfusion(norms: readonly string[], index: number, rules: readonly ConfusionRule[] = CONFUSION_RULES): string | undefined {
  const word = norms[index]!;
  const prev = norms[index - 1];
  const next = norms[index + 1];
  for (const rule of rules) {
    if (rule.word !== word) continue;
    const prevOk = (rule.initial && (prev === undefined || prev === "," || prev === ";")) || (prev !== undefined && (rule.after ?? []).includes(prev));
    if (!prevOk) continue;
    if (rule.before && (next === undefined || !rule.before.includes(next))) continue;
    return rule.to;
  }
  return undefined;
}
