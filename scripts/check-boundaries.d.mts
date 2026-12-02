export interface PackageRule {
  /** Package directory relative to the repository root. */
  readonly dir: string;
  /** Bare package names this package may import. */
  readonly allowedPackages: readonly string[];
  readonly allowNodeBuiltins: boolean;
  /** When false, package.json must declare no dependencies/peer/optional dependencies. */
  readonly allowRuntimeDependencies: boolean;
  /** Packages that may only be imported from one subdirectory of src/ (e.g. the worker). */
  readonly restricted?: { readonly packages: readonly string[]; readonly onlyUnder: string };
}

export interface Violation {
  readonly file: string;
  readonly specifier: string;
  readonly rule: string;
}

export const DEFAULT_RULES: readonly PackageRule[];
export function extractImports(source: string): string[];
export function checkBoundaries(root: string, rules?: readonly PackageRule[]): Violation[];
