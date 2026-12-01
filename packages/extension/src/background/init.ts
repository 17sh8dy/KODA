/** Structural subset of vscode.CancellationToken, so this stays unit-testable without VS Code. */
export interface CancellationLike {
  readonly isCancellationRequested: boolean;
}

export type InitResult<T> = { readonly outcome: "completed"; readonly value: T } | { readonly outcome: "cancelled" };

/**
 * Deferred background initialization (ADR 0006). Started only after the sidebar is ready,
 * never from activate(). Phase 1 builds the instruction interpreter here (spelling index,
 * lexicon); Phase 2 adds project indexing.
 */
export async function runBackgroundInit<T>(
  token: CancellationLike,
  report: (status: string) => void,
  work: () => T,
): Promise<InitResult<T>> {
  report("Initializing…");
  // Yield to the event loop so initialization never runs synchronously with its caller.
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  if (token.isCancellationRequested) {
    report("Initialization cancelled");
    return { outcome: "cancelled" };
  }
  const value = work();
  if (token.isCancellationRequested) {
    report("Initialization cancelled");
    return { outcome: "cancelled" };
  }
  report("Ready");
  return { outcome: "completed", value };
}
