import { describe, expect, it } from "vitest";
import { decide, DEFAULT_POLICY_CONFIG, type Assessment, type Effect } from "../src/index.js";

const confident = (effect: Effect): Assessment => ({
  confidence: 0.95,
  margin: 0.5,
  unresolvedSlots: [],
  contradictions: [],
  unsupported: false,
  effect,
});

describe("decide", () => {
  it("executes confident read-only requests", () => {
    expect(decide(confident("read"))).toEqual({ disposition: "execute", reasons: [{ code: "read_only" }] });
  });

  it("previews confident write requests", () => {
    expect(decide(confident("write"))).toEqual({
      disposition: "preview",
      reasons: [{ code: "write_requires_approval" }],
    });
  });

  it("refuses contradictions before anything else", () => {
    const d = decide({ ...confident("read"), contradictions: ["rename to two names"], unresolvedSlots: ["x"] });
    expect(d.disposition).toBe("refuse");
    expect(d.reasons).toEqual([{ code: "contradiction", detail: "rename to two names" }]);
  });

  it("refuses unsupported requests first", () => {
    const d = decide({ ...confident("read"), unsupported: true, contradictions: ["x"] });
    expect(d).toEqual({ disposition: "refuse", reasons: [{ code: "unsupported_request" }] });
  });

  it("clarifies unresolved slots even when confident", () => {
    const d = decide({ ...confident("read"), unresolvedSlots: ["target", "file"] });
    expect(d).toEqual({ disposition: "clarify", reasons: [{ code: "unresolved_slots", detail: "target, file" }] });
  });

  it("applies thresholds exactly at the boundary", () => {
    const { minConfidence, minMargin } = DEFAULT_POLICY_CONFIG;
    expect(decide({ ...confident("read"), confidence: minConfidence }).disposition).toBe("execute");
    expect(decide({ ...confident("read"), confidence: minConfidence - 1e-9 }).disposition).toBe("clarify");
    expect(decide({ ...confident("read"), margin: minMargin }).disposition).toBe("execute");
    expect(decide({ ...confident("read"), margin: minMargin - 1e-9 }).disposition).toBe("clarify");
  });

  it("collects every clarification reason", () => {
    const d = decide({ ...confident("write"), confidence: 0.1, margin: 0, unresolvedSlots: ["target"] });
    expect(d.disposition).toBe("clarify");
    expect(d.reasons.map((r) => r.code)).toEqual(["unresolved_slots", "low_confidence", "narrow_margin"]);
  });

  it("honours a custom config", () => {
    const strict = { version: "test", minConfidence: 0.99, minMargin: 0.9 };
    expect(decide(confident("read"), strict).disposition).toBe("clarify");
  });

  it.each([Number.NaN, -0.01, 1.01, Number.POSITIVE_INFINITY])("rejects invalid confidence %s", (confidence) => {
    expect(() => decide({ ...confident("read"), confidence })).toThrow(RangeError);
  });

  it("rejects invalid margin, effect and config", () => {
    expect(() => decide({ ...confident("read"), margin: 2 })).toThrow(RangeError);
    expect(() => decide({ ...confident("read"), effect: "delete" as Effect })).toThrow(RangeError);
    expect(() => decide(confident("read"), { version: "x", minConfidence: 1.5, minMargin: 0 })).toThrow(RangeError);
  });

  it("INVARIANT: a write effect never yields execute (exhaustive grid)", () => {
    const values = [0, 0.01, 0.15, 0.5, 0.79, 0.8, 0.81, 0.99, 1];
    const configs = [DEFAULT_POLICY_CONFIG, { version: "lax", minConfidence: 0, minMargin: 0 }];
    let checked = 0;
    for (const config of configs)
      for (const confidence of values)
        for (const margin of values)
          for (const unresolvedSlots of [[], ["x"]])
            for (const contradictions of [[], ["c"]]) {
              const d = decide(
                { confidence, margin, unresolvedSlots, contradictions, unsupported: false, effect: "write" },
                config,
              );
              expect(d.disposition).not.toBe("execute");
              checked++;
            }
    expect(checked).toBe(2 * 9 * 9 * 2 * 2);
  });
});
