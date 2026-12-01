export const CORE_VERSION = "0.0.1";

export type { Effect, SlotType, InputSpec, OperationDescriptor } from "./operations/types.js";
export { OperationRegistry } from "./operations/registry.js";

export type { Binding, PlanStep, Plan } from "./plan/types.js";
export { validatePlan } from "./plan/validate.js";
export type { PlanError, PlanErrorCode, PlanValidation } from "./plan/validate.js";

export { decide, DEFAULT_POLICY_CONFIG } from "./policy/policy.js";
export type { Assessment, Decision, Disposition, PolicyConfig, Reason, ReasonCode } from "./policy/policy.js";
