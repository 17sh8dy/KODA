import { describe, expect, it } from "vitest";
import { createLinker } from "../src/nlu/link.js";
import { APPROACHES, createInterpreter, normalize, tokenize, type Vocabulary } from "../src/index.js";

const VOCAB: Vocabulary = {
  id: "test",
  symbols: [
    { name: "Player", kind: "class" },
    { name: "health", kind: "field", container: "Player" },
    { name: "speed", kind: "field", container: "Player" },
    { name: "PlayerController", kind: "class" },
    { name: "playerSpeed", kind: "field", container: "PlayerController" },
    { name: "update", kind: "method", container: "PlayerController" },
    { name: "Enemy", kind: "class" },
    { name: "health", kind: "field", container: "Enemy" },
    { name: "update", kind: "method", container: "Enemy" },
    { name: "EventEmitter", kind: "class" },
    { name: "emit", kind: "method", container: "EventEmitter" },
    { name: "HealthBar", kind: "class" },
    { name: "render", kind: "method", container: "HealthBar" },
  ],
};

const linker = createLinker(VOCAB, { threshold: 0.6, margin: 0.15 });
const words = (text: string) => tokenize(normalize(text));

describe("linker", () => {
  it.each([
    ["Player", "Player"],
    ["player", "Player"],
    ["player controls", "PlayerController"],
    ["plyerSpeed", "PlayerController.playerSpeed"],
    ["speed", "Player.speed"],
    ["Enemy.update", "Enemy.update"],
    ["render HealthBar", "HealthBar.render"],
    ["event emitter", "EventEmitter"],
  ])("resolves %j to %s", (text, expected) => {
    expect(linker.link(words(text), []).resolved).toBe(expected);
  });

  it.each(["update", "health"])("reports %j as ambiguous with candidates", (text) => {
    const result = linker.link(words(text), []);
    expect(result.resolved).toBeUndefined();
    expect(result.candidates.length).toBeGreaterThanOrEqual(2);
  });

  it("finds nothing for unknown symbols", () => {
    expect(linker.link(words("spawnBoss"), [])).toEqual({ candidates: [] });
  });

  it("uses kind hints and kind restrictions", () => {
    expect(linker.link(words("player"), [], ["field"]).resolved).not.toBe("Player");
    expect(linker.link(words("player"), ["class"]).resolved).toBe("Player");
  });

  it("knows which words refer to the project", () => {
    expect(linker.mentions("enemy")).toBe(true);
    expect(linker.mentions("pizza")).toBe(false);
  });
});

describe("interpreter (approach E: linking, editor context, clarification)", () => {
  const e = createInterpreter({ config: APPROACHES.E, vocabulary: VOCAB });

  it("resolves targets to project symbols", () => {
    const r = e.interpret("fix the error in the player controlls");
    expect(r.steps[0]?.slots.target).toMatchObject({ kind: "symbol", resolved: "PlayerController" });
    expect(r.decision.disposition).toBe("preview");
  });

  it("asks which symbol is meant when a name is ambiguous", () => {
    const r = e.interpret("explain update");
    expect(r.decision.disposition).toBe("clarify");
    expect(r.clarification?.choices).toEqual(expect.arrayContaining(["Enemy.update", "PlayerController.update"]));
  });

  it("asks when a symbol does not exist", () => {
    const r = e.interpret("find where spawnBoss is used");
    expect(r.decision.disposition).toBe("clarify");
    expect(r.clarification?.question).toMatch(/couldn't find "spawnBoss"/);
  });

  it("resolves 'this' from the editor selection, and asks when nothing is selected", () => {
    expect(e.interpret("explain this", { selection: "Enemy.update" }).steps[0]?.slots.target).toMatchObject({
      kind: "editor",
      resolved: "Enemy.update",
    });
    const r = e.interpret("fix it", {});
    expect(r.decision.disposition).toBe("clarify");
    expect(r.clarification?.question).toMatch(/Nothing is selected/);
  });

  it("asks for a missing new name", () => {
    expect(e.interpret("rename it", { selection: "Player.speed" }).clarification?.question).toBe("What should the new name be?");
  });

  it("treats project words as code-related rather than unsupported", () => {
    const r = e.interpret("enemy");
    expect(r.unsupported).toBe(false);
    expect(r.decision.disposition).toBe("clarify");
  });

  it("never executes a write", () => {
    for (const text of ["rename speed to moveSpeed", "add a heal method to Enemy", "make the update faster", "fix Player"]) {
      expect(e.interpret(text, { selection: "Player" }).decision.disposition).not.toBe("execute");
    }
  });
});

describe("exact, case-sensitive names", () => {
  const vocabulary: Vocabulary = {
    id: "case",
    symbols: [
      { name: "Player", kind: "interface" },
      { name: "player", kind: "variable" },
      { name: "createPlayer", kind: "function" },
      { name: "Score", kind: "class" },
      { name: "score", kind: "field", container: "Game" },
      { name: "score", kind: "field", container: "Match" },
    ],
  };
  const cased = createLinker(vocabulary, { threshold: 0.6, margin: 0.15 });
  const interpreter = createInterpreter({ config: APPROACHES.shipped, vocabulary });

  it.each(["Player", "player", "createPlayer", "Score", "Game.score"])("resolves %j to itself", (text) => {
    expect(cased.link(words(`find ${text}`).slice(1), []).resolved).toBe(text);
  });

  it("answers 'where is Player defined' without asking", () => {
    const r = interpreter.interpret("where is Player defined");
    expect(r.decision.disposition).toBe("execute");
    expect(r.steps[0]?.slots.target).toMatchObject({ resolved: "Player" });
  });

  it("stays ambiguous when several names match exactly", () => {
    expect(cased.link(words("score"), []).resolved).toBeUndefined();
  });

  it("stays ambiguous when no name matches the typed case", () => {
    expect(cased.link(words("PLAYER"), []).resolved).toBeUndefined();
  });
});
