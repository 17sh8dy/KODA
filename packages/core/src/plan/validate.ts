import type { OperationRegistry } from "../operations/registry.js";
import type { Effect } from "../operations/types.js";
import type { Plan, PlanStep } from "./types.js";

export type PlanErrorCode =
  | "empty_plan"
  | "duplicate_step_id"
  | "unknown_operation"
  | "missing_input"
  | "unexpected_input"
  | "dangling_ref"
  | "unknown_output"
  | "type_mismatch"
  | "cycle";

export interface PlanError {
  readonly code: PlanErrorCode;
  readonly step?: string;
  readonly message: string;
}

export type PlanValidation =
  | {
      readonly ok: true;
      /** Step ids in a valid execution order (stable: ties keep plan order). */
      readonly order: readonly string[];
      /** `write` if any step writes. */
      readonly effect: Effect;
    }
  | { readonly ok: false; readonly errors: readonly PlanError[] };

export function validatePlan(plan: Plan, registry: OperationRegistry): PlanValidation {
  const errors: PlanError[] = [];
  if (plan.steps.length === 0) {
    return { ok: false, errors: [{ code: "empty_plan", message: "Plan has no steps" }] };
  }

  const stepsById = new Map<string, PlanStep>();
  for (const step of plan.steps) {
    if (stepsById.has(step.id)) {
      errors.push({ code: "duplicate_step_id", step: step.id, message: `Duplicate step id "${step.id}"` });
    } else {
      stepsById.set(step.id, step);
    }
  }

  // dependencies[stepId] = ids of steps it references
  const dependencies = new Map<string, Set<string>>();
  let effect: Effect = "read";

  for (const step of stepsById.values()) {
    const deps = new Set<string>();
    dependencies.set(step.id, deps);

    const operation = registry.get(step.operation);
    if (!operation) {
      errors.push({ code: "unknown_operation", step: step.id, message: `Unknown operation "${step.operation}"` });
      continue;
    }
    if (operation.effect === "write") effect = "write";

    for (const [name, spec] of Object.entries(operation.inputs)) {
      if (!spec.optional && !(name in step.inputs)) {
        errors.push({ code: "missing_input", step: step.id, message: `Missing required input "${name}"` });
      }
    }

    for (const [name, binding] of Object.entries(step.inputs)) {
      const spec = operation.inputs[name];
      if (!spec) {
        errors.push({ code: "unexpected_input", step: step.id, message: `Operation "${operation.id}" has no input "${name}"` });
        continue;
      }
      if (binding.kind === "literal") continue;

      const source = stepsById.get(binding.step);
      if (!source) {
        errors.push({ code: "dangling_ref", step: step.id, message: `Input "${name}" references unknown step "${binding.step}"` });
        continue;
      }
      deps.add(source.id);
      const sourceOperation = registry.get(source.operation);
      if (!sourceOperation) continue; // reported on the source step
      const outputType = sourceOperation.outputs[binding.output];
      if (outputType === undefined) {
        errors.push({
          code: "unknown_output",
          step: step.id,
          message: `Step "${source.id}" (${sourceOperation.id}) has no output "${binding.output}"`,
        });
      } else if (outputType !== spec.type) {
        errors.push({
          code: "type_mismatch",
          step: step.id,
          message: `Input "${name}" expects ${spec.type} but "${source.id}.${binding.output}" is ${outputType}`,
        });
      }
    }
  }

  const order = topologicalOrder([...stepsById.keys()], dependencies);
  if (!order) {
    errors.push({ code: "cycle", message: "Plan steps contain a dependency cycle" });
  }

  if (errors.length > 0 || !order) return { ok: false, errors };
  return { ok: true, order, effect };
}

/** Kahn's algorithm; picks the earliest ready step in plan order for determinism. Null on cycle. */
function topologicalOrder(ids: readonly string[], dependencies: ReadonlyMap<string, ReadonlySet<string>>): string[] | null {
  const remaining = new Map<string, number>();
  for (const id of ids) remaining.set(id, dependencies.get(id)?.size ?? 0);

  const order: string[] = [];
  while (order.length < ids.length) {
    const next = ids.find((id) => remaining.get(id) === 0);
    if (next === undefined) return null;
    order.push(next);
    remaining.set(next, -1);
    for (const id of ids) {
      if (dependencies.get(id)?.has(next)) remaining.set(id, (remaining.get(id) ?? 0) - 1);
    }
  }
  return order;
}
