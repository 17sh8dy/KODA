import { describe, expect, it } from "vitest";
import { APPROACHES, createInterpreter } from "../src/index.js";

const a = createInterpreter({ config: APPROACHES.A });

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
