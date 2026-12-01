import { APPROACHES, createInterpreter } from "@koda/core";
import { describe, expect, it } from "vitest";
import { toView } from "../../src/sidebar/view.js";

const interpreter = createInterpreter({ config: APPROACHES.shipped });

describe("toView", () => {
  it("describes a write request as needing approval", () => {
    const view = toView(interpreter.interpret("creat a class called Inventory"));
    expect(view.disposition).toBe("preview");
    expect(view.headline).toMatch(/approval/);
    expect(view.steps).toEqual([{ operation: "s1: create class", slots: ["name: Inventory"] }]);
    expect(view.corrections).toEqual(["creat → create"]);
    expect(view.note).toMatch(/does not read or change your code/);
  });

  it("shows clarification questions and choices", () => {
    const view = toView(interpreter.interpret("rename it", { selection: "speed" }));
    expect(view.disposition).toBe("clarify");
    expect(view.question).toBe("What should the new name be?");
  });

  it("produces only plain strings", () => {
    const view = toView(interpreter.interpret("explain this and find its usages", { selection: "Player.update" }));
    const values = JSON.stringify(view);
    expect(JSON.parse(values)).toEqual(view);
    expect(view.steps.flatMap((s) => s.slots)).toContain("target: Player.update");
  });
});
