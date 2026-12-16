import { APPROACHES, createInterpreter, type StepResult } from "@koda/core";
import { describe, expect, it } from "vitest";
import { toResultViews, toView } from "../../src/sidebar/view.js";

const interpreter = createInterpreter({ config: APPROACHES.shipped });

describe("toView", () => {
  it("describes a write request as needing approval in a later phase", () => {
    const view = toView(interpreter.interpret("creat a class called Inventory"));
    expect(view.disposition).toBe("preview");
    expect(view.headline).toMatch(/approval/);
    expect(view.steps).toEqual([{ operation: "s1: create class", slots: ["name: Inventory"] }]);
    expect(view.corrections).toEqual(["creat → create"]);
    expect(view.note).toMatch(/Apply/);
  });

  it("shows clarification questions and choices", () => {
    const view = toView(interpreter.interpret("rename it", { selection: "speed" }));
    expect(view.disposition).toBe("clarify");
    expect(view.question).toBe("What should the new name be?");
  });

  it("says whether answers come from a loaded project", () => {
    const r = interpreter.interpret("explain this", { selection: "Player.update" });
    expect(toView(r, true).note).toMatch(/TypeScript compiler/);
    expect(toView(r, false).note).toMatch(/No TypeScript workspace/);
  });
});

describe("toResultViews", () => {
  it("turns results into plain, clickable views", () => {
    const results: StepResult[] = [
      { step: "s1", kind: "locations", title: "1 usage", locations: [{ file: "src/a.ts", line: 3, column: 5, preview: "a()" }] },
      { step: "s2", kind: "explanation", title: "a", lines: ["`a` is a function."] },
      {
        step: "s3",
        kind: "diagnostics",
        title: "1 problem",
        items: [{ code: 2322, location: { file: "src/a.ts", line: 4, column: 1 }, compilerMessage: "bad", title: "TS2322: x", explanation: "why", fix: "fix", curated: true }],
      },
      { step: "s4", kind: "message", title: "None", message: "nothing" },
    ];
    const views = toResultViews(results);
    expect(views[0]).toEqual({ title: "1 usage", lines: [], locations: [{ label: "src/a.ts:3", preview: "a()", file: "src/a.ts", line: 3, column: 5 }] });
    expect(views[1]?.lines).toEqual(["a is a function."]);
    expect(views[2]?.lines).toEqual(["TS2322: x — src/a.ts:4", "Compiler: bad", "Why: why", "Fix: fix"]);
    expect(views[3]).toEqual({ title: "None", lines: ["nothing"], locations: [] });
    expect(JSON.parse(JSON.stringify(views))).toEqual(views);
  });
});

describe("clarification choices", () => {
  it("never offers a click that would repeat the same question", () => {
    const vocabulary = {
      id: "v",
      symbols: [
        { name: "update", kind: "function" as const },
        { name: "update", kind: "method" as const, container: "Enemy" },
      ],
    };
    const view = toView(createInterpreter({ config: APPROACHES.shipped, vocabulary }).interpret("explain update"));
    expect(view.retries).toContain("explain Enemy.update");
    expect(view.retries).not.toContain("explain update");
    expect(view.note).toMatch(/using "this"/);
  });
});
