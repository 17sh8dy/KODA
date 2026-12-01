import { describe, expect, it } from "vitest";
import { validatePlan, type Binding, type Plan, type PlanErrorCode } from "../src/index.js";
import { testRegistry } from "./fixtures.js";

const lit = (value: string): Binding => ({ kind: "literal", value });
const ref = (step: string, output: string): Binding => ({ kind: "ref", step, output });

function errorCodes(plan: Plan): PlanErrorCode[] {
  const result = validatePlan(plan, testRegistry());
  if (result.ok) throw new Error("expected validation to fail");
  return result.errors.map((e) => e.code);
}

describe("validatePlan", () => {
  it("accepts a multi-step plan and returns a dependency order", () => {
    const plan: Plan = {
      steps: [
        // Listed before its dependency on purpose: order comes from refs, not position.
        { id: "s2", operation: "add_method", inputs: { target: ref("s1", "class"), name: lit("save") } },
        { id: "s1", operation: "create_class", inputs: { name: lit("Inventory") } },
      ],
    };
    const result = validatePlan(plan, testRegistry());
    expect(result).toEqual({ ok: true, order: ["s1", "s2"], effect: "write" });
  });

  it("keeps plan order for independent steps and reports read effect", () => {
    const plan: Plan = {
      steps: [
        { id: "a", operation: "find_symbol", inputs: { name: lit("Player") } },
        { id: "b", operation: "find_symbol", inputs: { name: lit("Enemy") } },
      ],
    };
    expect(validatePlan(plan, testRegistry())).toEqual({ ok: true, order: ["a", "b"], effect: "read" });
  });

  it("allows omitting optional inputs", () => {
    const plan: Plan = { steps: [{ id: "s", operation: "create_class", inputs: { name: lit("A") } }] };
    expect(validatePlan(plan, testRegistry()).ok).toBe(true);
  });

  it("rejects an empty plan", () => {
    expect(errorCodes({ steps: [] })).toEqual(["empty_plan"]);
  });

  it("rejects duplicate step ids", () => {
    const step = { id: "s", operation: "find_symbol", inputs: { name: lit("A") } };
    expect(errorCodes({ steps: [step, step] })).toContain("duplicate_step_id");
  });

  it("rejects unknown operations", () => {
    expect(errorCodes({ steps: [{ id: "s", operation: "teleport", inputs: {} }] })).toEqual(["unknown_operation"]);
  });

  it("rejects missing and unexpected inputs", () => {
    const codes = errorCodes({ steps: [{ id: "s", operation: "find_symbol", inputs: { nme: lit("A") } }] });
    expect(codes.sort()).toEqual(["missing_input", "unexpected_input"]);
  });

  it("rejects references to unknown steps", () => {
    const codes = errorCodes({
      steps: [{ id: "s", operation: "add_method", inputs: { target: ref("ghost", "class"), name: lit("m") } }],
    });
    expect(codes).toEqual(["dangling_ref"]);
  });

  it("rejects references to unknown outputs", () => {
    const codes = errorCodes({
      steps: [
        { id: "a", operation: "create_class", inputs: { name: lit("A") } },
        { id: "b", operation: "add_method", inputs: { target: ref("a", "nope"), name: lit("m") } },
      ],
    });
    expect(codes).toEqual(["unknown_output"]);
  });

  it("rejects slot-type mismatches", () => {
    const codes = errorCodes({
      steps: [
        { id: "a", operation: "create_class", inputs: { name: lit("A") } },
        // "file" output is of type file; target expects symbol
        { id: "b", operation: "add_method", inputs: { target: ref("a", "file"), name: lit("m") } },
      ],
    });
    expect(codes).toEqual(["type_mismatch"]);
  });

  it("rejects cycles, including self-references", () => {
    expect(
      errorCodes({
        steps: [
          { id: "a", operation: "add_method", inputs: { target: ref("b", "method"), name: lit("x") } },
          { id: "b", operation: "add_method", inputs: { target: ref("a", "method"), name: lit("y") } },
        ],
      }),
    ).toEqual(["cycle"]);
    expect(
      errorCodes({
        steps: [{ id: "a", operation: "add_method", inputs: { target: ref("a", "method"), name: lit("x") } }],
      }),
    ).toEqual(["cycle"]);
  });

  it("reports every error with the offending step", () => {
    const result = validatePlan(
      {
        steps: [
          { id: "a", operation: "teleport", inputs: {} },
          { id: "b", operation: "find_symbol", inputs: {} },
        ],
      },
      testRegistry(),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map((e) => [e.code, e.step])).toEqual([
        ["unknown_operation", "a"],
        ["missing_input", "b"],
      ]);
    }
  });
});
