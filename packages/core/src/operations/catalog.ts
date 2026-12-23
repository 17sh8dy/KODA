import { OperationRegistry } from "./registry.js";
import type { OperationDescriptor } from "./types.js";

/**
 * Operations Koda can recognize in Phase 1 (semantics only; implementations come in later phases).
 * Slot types: "name" (a new identifier), "text" (free description), "symbol" (an existing symbol).
 *
 * `delete_symbol` was added by the Phase 1 extensibility experiment through data only
 * (this descriptor + a concept + a signature), with no pipeline code changes.
 */
export const CATALOG: readonly OperationDescriptor[] = [
  {
    id: "create_function",
    effect: "write",
    inputs: { name: { type: "name", optional: true }, purpose: { type: "text", optional: true } },
    outputs: { function: "symbol" },
  },
  {
    id: "create_class",
    effect: "write",
    inputs: { name: { type: "name", optional: true }, purpose: { type: "text", optional: true } },
    outputs: { class: "symbol" },
  },
  {
    id: "create_interface",
    effect: "write",
    inputs: { name: { type: "name", optional: true }, purpose: { type: "text", optional: true } },
    outputs: { interface: "symbol" },
  },
  {
    id: "create_enum",
    effect: "write",
    inputs: { name: { type: "name", optional: true }, purpose: { type: "text", optional: true } },
    outputs: { enum: "symbol" },
  },
  {
    id: "add_method",
    effect: "write",
    inputs: {
      target: { type: "symbol" },
      name: { type: "name", optional: true },
      purpose: { type: "text", optional: true },
    },
    outputs: { method: "symbol" },
  },
  {
    id: "add_field",
    effect: "write",
    inputs: { target: { type: "symbol" }, name: { type: "name", optional: true } },
    outputs: { field: "symbol" },
  },
  {
    id: "add_feature",
    effect: "write",
    inputs: { purpose: { type: "text" }, target: { type: "symbol", optional: true } },
    outputs: { feature: "symbol" },
  },
  { id: "find_usages", effect: "read", inputs: { target: { type: "symbol" } }, outputs: {} },
  { id: "find_definition", effect: "read", inputs: { target: { type: "symbol" } }, outputs: { symbol: "symbol" } },
  { id: "explain_code", effect: "read", inputs: { target: { type: "symbol" } }, outputs: {} },
  { id: "explain_error", effect: "read", inputs: { target: { type: "symbol", optional: true } }, outputs: {} },
  { id: "fix_error", effect: "write", inputs: { target: { type: "symbol", optional: true } }, outputs: {} },
  {
    id: "rename_symbol",
    effect: "write",
    inputs: { target: { type: "symbol" }, newName: { type: "name" } },
    outputs: { symbol: "symbol" },
  },
  { id: "optimize_performance", effect: "write", inputs: { target: { type: "symbol" } }, outputs: {} },
  { id: "generate_tests", effect: "write", inputs: { target: { type: "symbol" } }, outputs: { tests: "symbol" } },
  { id: "delete_symbol", effect: "write", inputs: { target: { type: "symbol" } }, outputs: {} },
];

export function createCatalogRegistry(extra: readonly OperationDescriptor[] = []): OperationRegistry {
  return new OperationRegistry([...CATALOG, ...extra]);
}
