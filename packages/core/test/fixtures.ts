import { OperationRegistry, type OperationDescriptor } from "../src/index.js";

/** Test-only operations. Phase 0 registers no production operations. */
export const TEST_OPERATIONS: readonly OperationDescriptor[] = [
  {
    id: "find_symbol",
    effect: "read",
    inputs: { name: { type: "name" } },
    outputs: { symbol: "symbol" },
  },
  {
    id: "create_class",
    effect: "write",
    inputs: { name: { type: "name" }, file: { type: "file", optional: true } },
    outputs: { class: "symbol", file: "file" },
  },
  {
    id: "add_method",
    effect: "write",
    inputs: { target: { type: "symbol" }, name: { type: "name" } },
    outputs: { method: "symbol" },
  },
];

export function testRegistry(): OperationRegistry {
  return new OperationRegistry(TEST_OPERATIONS);
}
