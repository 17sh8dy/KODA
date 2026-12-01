export const CORE_VERSION = "0.1.0";

export type { Effect, SlotType, InputSpec, OperationDescriptor } from "./operations/types.js";
export { OperationRegistry } from "./operations/registry.js";
export { CATALOG, createCatalogRegistry } from "./operations/catalog.js";

export type { Binding, PlanStep, Plan } from "./plan/types.js";
export { validatePlan } from "./plan/validate.js";
export type { PlanError, PlanErrorCode, PlanValidation } from "./plan/validate.js";

export { decide, DEFAULT_POLICY_CONFIG } from "./policy/policy.js";
export type { Assessment, Decision, Disposition, PolicyConfig, Reason, ReasonCode } from "./policy/policy.js";

export type {
  Clarification,
  Correction,
  EditorContext,
  InterpretedStep,
  Interpretation,
  SlotValue,
  SymbolCandidate,
  SymbolEntry,
  SymbolKind,
  Vocabulary,
} from "./nlu/types.js";
