import { describe, expect, it } from "vitest";
import { applyNoise, createRng, corruptWord } from "../src/noise.js";

const SENTENCE = "please create a function that saves the players progress in PlayerController";

describe("noise generator", () => {
  it("is deterministic for a given seed", () => {
    const a = applyNoise(SENTENCE, { rate: 0.5, identifiers: true }, createRng(42));
    const b = applyNoise(SENTENCE, { rate: 0.5, identifiers: true }, createRng(42));
    expect(a).toEqual(b);
    const c = applyNoise(SENTENCE, { rate: 0.5, identifiers: true }, createRng(43));
    expect(c.text).not.toBe(a.text);
  });

  it("leaves text unchanged at rate 0", () => {
    expect(applyNoise(SENTENCE, { rate: 0, identifiers: true }, createRng(1))).toEqual({ text: SENTENCE, changes: [] });
  });

  it("protects identifier-like words unless asked", () => {
    for (let seed = 0; seed < 50; seed++) {
      const { text } = applyNoise(SENTENCE, { rate: 1, identifiers: false }, createRng(seed));
      expect(text).toContain("PlayerController");
    }
  });

  it("applies roughly the requested rate", () => {
    const rng = createRng(7);
    let words = 0;
    let changed = 0;
    for (let i = 0; i < 400; i++) {
      const { changes } = applyNoise(SENTENCE, { rate: 0.2, identifiers: true }, rng);
      words += 10; // eligible words of length >= 3 in SENTENCE
      changed += changes.length;
    }
    expect(changed / words).toBeGreaterThan(0.12);
    expect(changed / words).toBeLessThan(0.22);
  });

  it("makes single small edits", () => {
    const rng = createRng(3);
    for (let i = 0; i < 200; i++) {
      const out = corruptWord("function", rng);
      expect(Math.abs(out.length - "function".length)).toBeLessThanOrEqual(1);
    }
  });
});
