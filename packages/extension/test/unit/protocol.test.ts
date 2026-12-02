import { describe, expect, it } from "vitest";
import { MAX_INSTRUCTION_LENGTH, parseWebviewMessage } from "../../src/sidebar/protocol.js";

describe("parseWebviewMessage", () => {
  it("accepts ready and instruction messages", () => {
    expect(parseWebviewMessage({ type: "ready" })).toEqual({ type: "ready" });
    expect(parseWebviewMessage({ type: "instruction", text: "  find usages  " })).toEqual({
      type: "instruction",
      text: "find usages",
    });
  });

  it("accepts an instruction at the length limit and rejects one over it", () => {
    expect(parseWebviewMessage({ type: "instruction", text: "a".repeat(MAX_INSTRUCTION_LENGTH) })).not.toBeNull();
    expect(parseWebviewMessage({ type: "instruction", text: "a".repeat(MAX_INSTRUCTION_LENGTH + 1) })).toBeNull();
  });

  it("accepts open requests for workspace-relative paths only", () => {
    expect(parseWebviewMessage({ type: "open", file: "src/player/Player.ts", line: 3, column: 14 })).toEqual({
      type: "open",
      file: "src/player/Player.ts",
      line: 3,
      column: 14,
    });
    for (const file of ["../secret.ts", "src/../../x.ts", "C:/Windows/x.ts", "/etc/passwd", "\\\\server\\share", "", "a//b.ts"]) {
      expect(parseWebviewMessage({ type: "open", file, line: 1, column: 1 }), file).toBeNull();
    }
    expect(parseWebviewMessage({ type: "open", file: "a.ts", line: 0, column: 1 })).toBeNull();
    expect(parseWebviewMessage({ type: "open", file: "a.ts", line: 1.5, column: 1 })).toBeNull();
    expect(parseWebviewMessage({ type: "open", file: "a.ts", line: 1, column: 1, extra: true })).toBeNull();
  });

  it.each([
    ["null", null],
    ["string", "ready"],
    ["array", [{ type: "ready" }]],
    ["unknown type", { type: "execute", text: "rm -rf" }],
    ["extra field on ready", { type: "ready", extra: 1 }],
    ["extra field on instruction", { type: "instruction", text: "x", apply: true }],
    ["non-string text", { type: "instruction", text: 42 }],
    ["blank text", { type: "instruction", text: "   " }],
    ["missing text", { type: "instruction" }],
  ])("rejects %s", (_label, raw) => {
    expect(parseWebviewMessage(raw)).toBeNull();
  });
});
