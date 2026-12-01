import { describe, expect, it } from "vitest";
import { APPROACHES, createInterpreter } from "../src/index.js";

const a = createInterpreter({ config: APPROACHES.A });

describe("interpreter (approach D: frames and multi-step)", () => {
  const d = createInterpreter({ config: APPROACHES.D });

  it("builds a multi-step plan where 'it' refers to the created class", () => {
    const r = d.interpret("creat a Quest class and add a complete method to it");
    expect(r.steps.map((s) => s.operation)).toEqual(["create_class", "add_method"]);
    expect(r.steps[1]?.slots.target).toEqual({ kind: "step", step: "s1", output: "class" });
    expect(r.plan?.steps[1]?.inputs.target).toEqual({ kind: "ref", step: "s1", output: "class" });
    expect(r.corrections).toContainEqual(expect.objectContaining({ from: "creat", to: "create" }));
  });

  it("copies the previous target when 'it' refers to an existing symbol", () => {
    const r = d.interpret("explain throttle and then find its usages");
    expect(r.steps.map((s) => [s.operation, s.slots.target])).toEqual([
      ["explain_code", { kind: "symbol", text: "throttle", candidates: [] }],
      ["find_usages", { kind: "symbol", text: "throttle", candidates: [] }],
    ]);
  });

  it("does not split noun phrases joined by 'and'", () => {
    expect(d.interpret("write a helper that clamps a value between min and max").steps).toHaveLength(1);
  });

  it("treats 'this function' as a reference, not something to create", () => {
    const r = d.interpret("make this funciton faster");
    expect(r.steps[0]).toMatchObject({ operation: "optimize_performance", slots: { target: { kind: "editor", ref: "selection" } } });
  });

  it("ignores argument phrases when choosing the operation", () => {
    expect(d.interpret("write unit tests for the Matrix class").steps[0]?.operation).toBe("generate_tests");
    expect(d.interpret("add a reset method to this class").steps[0]?.operation).toBe("add_method");
  });

  it("keeps gerund purpose clauses out of the request, even for lexicon verbs", () => {
    const r = d.interpret("give ProductRepository a method for deleting products");
    expect(r.steps[0]?.operation).toBe("add_method");
    expect(r.steps[0]?.slots.purpose).toEqual({ kind: "text", text: "deleting products" });
  });

  it("merges a statement and a request about the same thing", () => {
    const r = d.interpret("the login method is broken, fix it");
    expect(r.steps).toHaveLength(1);
    expect(r.steps[0]).toMatchObject({ operation: "fix_error", score: 1, slots: { target: { kind: "symbol", text: "login" } } });
  });
});

describe("interpreter (approach A)", () => {
  it("recognizes a create request and extracts the name", () => {
    const r = a.interpret("create a class called ScoreBoard");
    expect(r.steps).toHaveLength(1);
    expect(r.steps[0]).toMatchObject({ operation: "create_class", slots: { name: { kind: "text", text: "ScoreBoard" } } });
    expect(r.decision.disposition).toBe("preview");
    expect(r.plan?.steps[0]?.operation).toBe("create_class");
  });

  it("never lets a name literal's 'called' count as a usage request", () => {
    const r = a.interpret("add a method called respawn to the Player class");
    expect(r.steps[0]?.operation).toBe("add_method");
  });

  it("executes confident read-only requests", () => {
    // Approach A matches exact keywords only ("use", not "usages" — lemmatization arrives in C).
    const r = a.interpret("find every use of playerSpeed");
    expect(r.steps[0]).toMatchObject({ operation: "find_usages", slots: { target: { kind: "symbol", text: "playerSpeed" } } });
    expect(r.decision.disposition).toBe("execute");
  });

  it("refuses requests that are not about code", () => {
    for (const text of ["order me a pizza", "tell me a joke", "hello", "deploy this to production"]) {
      const r = a.interpret(text);
      expect(r.unsupported, text).toBe(true);
      expect(r.decision.disposition, text).toBe("refuse");
    }
  });

  it("asks for clarification when the request is about code but unclear", () => {
    const r = a.interpret("change stuff");
    expect(r.decision.disposition).toBe("clarify");
    expect(r.unsupported).toBe(false);
  });

  it("asks when a required slot is missing", () => {
    const r = a.interpret("rename it");
    expect(r.decision.disposition).toBe("clarify");
    expect(r.unresolved).toContain("s1.newName");
  });

  it("is deterministic and records a trace", () => {
    const x = a.interpret("explain this compiler error");
    const y = a.interpret("explain this compiler error");
    expect(y).toEqual(x);
    expect(x.trace.length).toBeGreaterThan(0);
    expect(x.steps[0]?.operation).toBe("explain_error");
  });
});
