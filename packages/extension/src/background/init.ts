/** Structural subset of vscode.CancellationToken, so this stays unit-testable without VS Code. */
export interface CancellationLike {
  readonly isCancellationRequested: boolean;
}

export type InitOutcome = "completed" | "cancelled";

/**
 * Deferred background initialization (ADR 0006). Started only after the sidebar is ready,
 * never from activate(). Phase 0 has nothing to index; Phase 2 adds project indexing here.
 */
export async function runBackgroundInit(
  token: CancellationLike,
  report: (status: string) => void,
): Promise<InitOutcome> {
  report("Initializing…");
  // Yield to the event loop so initialization never runs synchronously with its caller.
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  if (token.isCancellationRequested) {
    report("Initialization cancelled");
    return "cancelled";
  }
  report("Ready");
  return "completed";
}
