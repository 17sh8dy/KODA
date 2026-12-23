/**
 * Canonical intent labels for instruction datasets (train, dev and held-out).
 * FROZEN for Phase 1 (2026-11-30): held-out examples are written against this list.
 *
 * - Catalog operations (packages/core/src/operations/catalog.ts)
 * - `delete_symbol`: reserved for the extensibility experiment (added to the catalog via data only)
 * - `unsupported`: requests Koda should refuse
 */
export const INTENT_LABELS = [
  "create_function",
  "create_class",
  "add_method",
  "add_field",
  "add_feature",
  "find_usages",
  "find_definition",
  "explain_code",
  "explain_error",
  "fix_error",
  "rename_symbol",
  "optimize_performance",
  "generate_tests",
  "delete_symbol",
  "unsupported",
] as const;

export const RESERVED_LABELS = ["delete_symbol"] as const;

/** Operations added after the labels were frozen (ADR 0013). No dataset uses them. */
export const LATER_OPERATIONS: readonly string[] = ["create_interface", "create_enum"];

export type IntentLabel = (typeof INTENT_LABELS)[number];

export function isIntentLabel(value: string): value is IntentLabel {
  return (INTENT_LABELS as readonly string[]).includes(value);
}

export const DISPOSITIONS = ["execute", "preview", "clarify", "refuse"] as const;
export type ExpectedDisposition = (typeof DISPOSITIONS)[number];
