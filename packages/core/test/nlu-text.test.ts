import { describe, expect, it } from "vitest";
import { normalize, splitIdentifier, stem, tokenize } from "../src/index.js";

describe("normalize", () => {
  it("expands contractions but keeps possessives", () => {
    expect(normalize("what's wrong   with formatTime's name")).toBe("what is wrong with formatTime's name");
    expect(normalize("it doesn't work")).toBe("it does not work");
    expect(normalize("“quoted” ‘x’")).toBe("\"quoted\" 'x'");
  });
});

describe("tokenize", () => {
  it("classifies words, identifiers, code spans, numbers and punctuation", () => {
    const tokens = tokenize(normalize('Rename `old_name` to newName, then fix Player.update and "my thing" on line 12.'));
    expect(tokens.map((t) => [t.text, t.kind])).toEqual([
      ["Rename", "word"],
      ["old_name", "code"],
      ["to", "word"],
      ["newName", "identifier"],
      [",", "punct"],
      ["then", "word"],
      ["fix", "word"],
      ["Player.update", "identifier"],
      ["and", "word"],
      ["my thing", "code"],
      ["on", "word"],
      ["line", "word"],
      ["12", "number"],
      [".", "punct"],
    ]);
  });

  it("treats capitalized words as identifiers except at sentence start", () => {
    const tokens = tokenize("Explain the Weapon class");
    expect(tokens.map((t) => t.kind)).toEqual(["word", "word", "identifier", "word"]);
  });

  it("strips possessives and flags them", () => {
    const [token] = tokenize("formatTime's");
    expect(token).toMatchObject({ text: "formatTime", possessive: true, kind: "identifier" });
  });

  it("protects identifiers, code and numbers from correction", () => {
    expect(tokenize("fix plyerSpeed `x` 3 now").map((t) => t.protected)).toEqual([false, true, true, true, false]);
  });
});

describe("splitIdentifier", () => {
  it.each([
    ["PlayerController", ["player", "controller"]],
    ["playerSpeed", ["player", "speed"]],
    ["max_enemies", ["max", "enemies"]],
    ["LRUCache", ["lru", "cache"]],
    ["Vector2", ["vector2"]],
    ["Weapon.fire", ["weapon", "fire"]],
  ])("%s", (input, parts) => {
    expect(splitIdentifier(input)).toEqual(parts);
  });
});

describe("stem", () => {
  it("conflates common inflections for matching", () => {
    expect(stem("controls")).toBe(stem("controller"));
    expect(stem("managing")).toBe(stem("manager"));
    expect(stem("enemies")).toBe(stem("enemy"));
    expect(stem("pathfinding")).toBe(stem("pathfinder"));
    expect(stem("users")).toBe(stem("user"));
    expect(stem("classes")).toBe(stem("class"));
  });
});
