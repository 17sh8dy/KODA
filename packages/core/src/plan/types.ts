/** A step input is either a literal value or a named output of another step. */
export type Binding =
  | { readonly kind: "literal"; readonly value: string | number | boolean }
  | { readonly kind: "ref"; readonly step: string; readonly output: string };

export interface PlanStep {
  readonly id: string;
  readonly operation: string;
  readonly inputs: Readonly<Record<string, Binding>>;
}

/** A multi-step plan. Steps form a DAG through `ref` bindings (ADR 0005). */
export interface Plan {
  readonly steps: readonly PlanStep[];
}
