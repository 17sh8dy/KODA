/** Whether an operation only reads (navigation, explanation) or changes user code. */
export type Effect = "read" | "write";

/**
 * Slot types are open strings (e.g. "symbol", "name", "file") so new kinds of
 * values can be introduced without a schema change (ADR 0005).
 */
export type SlotType = string;

export interface InputSpec {
  readonly type: SlotType;
  readonly optional?: boolean;
}

/** Declarative description of one operation Koda can perform. */
export interface OperationDescriptor {
  readonly id: string;
  readonly effect: Effect;
  readonly inputs: Readonly<Record<string, InputSpec>>;
  readonly outputs: Readonly<Record<string, SlotType>>;
}
