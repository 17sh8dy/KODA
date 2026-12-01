/**
 * Canonical intent labels for instruction datasets (train, dev and held-out).
 * Phase 0 seed list; Phase 1 will revise it together with the NLU design.
 */
export const INTENT_LABELS = [
  "create_function",
  "create_class",
  "add_feature",
  "find_usages",
  "find_definition",
  "explain_code",
  "explain_error",
  "fix_error",
  "rename_symbol",
  "optimize_performance",
  "generate_tests",
  "unsupported",
] as const;

export type IntentLabel = (typeof INTENT_LABELS)[number];

export function isIntentLabel(value: string): value is IntentLabel {
  return (INTENT_LABELS as readonly string[]).includes(value);
}
