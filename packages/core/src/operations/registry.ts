import type { OperationDescriptor } from "./types.js";

const ID_PATTERN = /^[a-z][a-z0-9_.]*$/;

/** Holds the operations available to plans. Operations are data, not an enum (ADR 0005). */
export class OperationRegistry {
  readonly #operations = new Map<string, OperationDescriptor>();

  constructor(operations: Iterable<OperationDescriptor> = []) {
    for (const operation of operations) this.register(operation);
  }

  register(operation: OperationDescriptor): void {
    if (!ID_PATTERN.test(operation.id)) {
      throw new Error(`Invalid operation id "${operation.id}": expected ${ID_PATTERN}`);
    }
    if (operation.effect !== "read" && operation.effect !== "write") {
      throw new Error(`Operation "${operation.id}" has invalid effect "${String(operation.effect)}"`);
    }
    if (this.#operations.has(operation.id)) {
      throw new Error(`Operation "${operation.id}" is already registered`);
    }
    this.#operations.set(operation.id, operation);
  }

  get(id: string): OperationDescriptor | undefined {
    return this.#operations.get(id);
  }

  get size(): number {
    return this.#operations.size;
  }
}
