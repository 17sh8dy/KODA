import type { LexiconData, OperationDescriptor } from "@koda/core";

/** Data-only extensions a suite can load (step 8: the extensibility experiment). */
export function extensionFor(names: readonly string[]): { lexicon: LexiconData; operations: OperationDescriptor[] } | undefined {
  if (names.length === 0) return undefined;
  throw new Error(`Unknown extensions: ${names.join(", ")}`);
}
