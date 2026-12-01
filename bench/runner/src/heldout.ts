import { appendFileSync, existsSync, mkdirSync, realpathSync, statSync } from "node:fs";
import { dirname, sep } from "node:path";

export class HeldoutGuardError extends Error {}

export interface HeldoutRequest {
  /** True only when `--heldout` was passed explicitly. */
  readonly requested: boolean;
  /** Value of `--heldout-dir`, if given (takes precedence over the environment). */
  readonly dirFlag: string | undefined;
  /** Value of the KODA_HELDOUT_DIR environment variable. */
  readonly dirEnv: string | undefined;
  readonly repoRoot: string;
}

/**
 * Resolves the protected held-out directory, refusing when it was not explicitly requested,
 * has no configured location, does not exist, or lies inside the repository (ADR 0007).
 */
export function resolveHeldoutDir(request: HeldoutRequest): string {
  if (!request.requested) {
    throw new HeldoutGuardError("Held-out data is only loaded with an explicit --heldout flag.");
  }
  const configured = request.dirFlag ?? request.dirEnv;
  if (!configured) {
    throw new HeldoutGuardError("No held-out location configured: set KODA_HELDOUT_DIR or pass --heldout-dir.");
  }
  if (!existsSync(configured) || !statSync(configured).isDirectory()) {
    throw new HeldoutGuardError("The configured held-out location is not an existing directory.");
  }
  const dir = canonical(configured);
  const root = canonical(request.repoRoot);
  if (dir === root || dir.startsWith(root.endsWith(sep) ? root : root + sep)) {
    throw new HeldoutGuardError("Refusing a held-out directory inside the repository; it must live outside it.");
  }
  return realpathSync.native(configured);
}

/** Real path with symlinks/junctions resolved; case-folded on Windows for comparison. */
function canonical(path: string): string {
  const real = realpathSync.native(path);
  return process.platform === "win32" ? real.toLowerCase() : real;
}

export function appendLedger(ledgerPath: string, entry: unknown): void {
  mkdirSync(dirname(ledgerPath), { recursive: true });
  appendFileSync(ledgerPath, JSON.stringify(entry) + "\n", "utf8");
}
