import { describe, expect, it } from "vitest";
import { OperationRegistry, type OperationDescriptor } from "../src/index.js";
import { TEST_OPERATIONS } from "./fixtures.js";

const op = (overrides: Partial<OperationDescriptor>): OperationDescriptor => ({
  id: "noop",
  effect: "read",
  inputs: {},
  outputs: {},
  ...overrides,
});

describe("OperationRegistry", () => {
  it("registers and looks up operations", () => {
    const registry = new OperationRegistry(TEST_OPERATIONS);
    expect(registry.size).toBe(TEST_OPERATIONS.length);
    expect(registry.get("create_class")?.effect).toBe("write");
    expect(registry.get("missing")).toBeUndefined();
  });

  it("rejects duplicate ids", () => {
    const registry = new OperationRegistry([op({ id: "a" })]);
    expect(() => registry.register(op({ id: "a" }))).toThrow(/already registered/);
  });

  it("rejects malformed ids", () => {
    const registry = new OperationRegistry();
    for (const id of ["", "Create", "1abc", "has space", "dash-ed"]) {
      expect(() => registry.register(op({ id })), id).toThrow(/Invalid operation id/);
    }
  });

  it("rejects an invalid effect", () => {
    const registry = new OperationRegistry();
    expect(() => registry.register(op({ effect: "delete" as never }))).toThrow(/invalid effect/);
  });
});
