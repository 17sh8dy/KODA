import { describe, expect, it } from "vitest";
import { lemmaCandidates, lemmatize } from "../src/nlu/lemma.js";
import { applyConfusion } from "../src/nlu/spell/confusion.js";
import { createSpellingCorrector } from "../src/nlu/spell/corrector.js";
import { keyboardAdjacent, levenshtein, osaDistance, weightedDistance } from "../src/nlu/spell/distance.js";
import { phoneticKey } from "../src/nlu/spell/phonetic.js";
import { SymSpell } from "../src/nlu/spell/symspell.js";
import { GENERAL_WORDS, lexiconWordsFor, normalize, tokenize } from "../src/index.js";

describe("distances", () => {
  it("computes unit Levenshtein and OSA", () => {
    expect(levenshtein("kitten", "sitting")).toBe(3);
    expect(levenshtein("tets", "test")).toBe(2);
    expect(osaDistance("tets", "test")).toBe(1);
    expect(osaDistance("abc", "abc")).toBe(0);
  });

  it("knows QWERTY neighbours", () => {
    expect(keyboardAdjacent("q", "w")).toBe(true);
    expect(keyboardAdjacent("s", "w")).toBe(true);
    expect(keyboardAdjacent("a", "l")).toBe(false);
    expect(keyboardAdjacent("v", "b")).toBe(true);
  });

  it("weights typical typing errors below arbitrary edits", () => {
    expect(weightedDistance("tets", "test")).toBe(0.5); // transposition
    expect(weightedDistance("eror", "error")).toBe(0.5); // missing double letter
    expect(weightedDistance("fixx", "fix")).toBe(0.5); // extra double letter
    expect(weightedDistance("tesr", "test")).toBe(0.6); // adjacent key
    expect(weightedDistance("tesp", "test")).toBe(1); // non-adjacent key
    expect(weightedDistance("explane", "explain")).toBeGreaterThan(1);
  });
});

describe("SymSpell", () => {
  it("finds candidates within the edit distance, closest first", () => {
    const s = new SymSpell(2);
    for (const w of ["function", "functions", "fiction", "class", "method"]) s.add(w);
    expect(s.lookup("funtion")[0]).toEqual({ word: "function", distance: 1 });
    expect(s.lookup("calss").map((c) => c.word)).toContain("class");
    expect(s.lookup("zzzzzz")).toEqual([]);
    expect(s.has("method")).toBe(true);
    expect(s.size).toBe(5);
  });
});

describe("phoneticKey", () => {
  it("maps similar-sounding spellings together", () => {
    expect(phoneticKey("physics")).toBe(phoneticKey("fizics"));
    expect(phoneticKey("explane")).toBe(phoneticKey("explain"));
    expect(phoneticKey("class")).not.toBe(phoneticKey("method"));
  });
});

describe("confusion rules", () => {
  it("fixes were→where only in a where-question context", () => {
    expect(applyConfusion(["find", "were", "this", "is", "used"], 1)).toBe("where");
    expect(applyConfusion(["were", "is", "the", "method"], 0)).toBe("where");
    expect(applyConfusion(["the", "tests", "were", "failing"], 2)).toBeUndefined();
    expect(applyConfusion(["make", "it", "faster", "then", "before"], 3)).toBe("than");
  });
});

describe("lemmatization", () => {
  it("proposes base forms and prefers known words", () => {
    expect(lemmaCandidates("usages")).toContain("usage");
    expect(lemmaCandidates("defined")).toContain("define");
    expect(lemmaCandidates("running")).toContain("run");
    expect(lemmaCandidates("enemies")).toContain("enemy");
    const known = new Set(["use", "do", "test", "call"]);
    expect(lemmatize("using", (w) => known.has(w))).toBe("use");
    expect(lemmatize("does", (w) => known.has(w))).toBe("do");
    expect(lemmatize("tests", (w) => known.has(w))).toBe("test");
    expect(lemmatize("called", (w) => known.has(w))).toBe("call");
    expect(lemmatize("xyzzy", (w) => known.has(w))).toBe("xyzzy");
  });
});

describe("spelling corrector", () => {
  const weighted = createSpellingCorrector({
    mode: "weighted",
    confusionSets: true,
    phonetic: true,
    lexiconWords: lexiconWordsFor(),
    generalWords: GENERAL_WORDS,
    projectWords: ["player", "controller", "gravity", "inventory", "manager"],
  });
  const fix = (text: string) =>
    weighted
      .correct(tokenize(normalize(text)))
      .tokens.map((t) => t.norm)
      .join(" ");

  it("corrects common typos towards lexicon and project words", () => {
    expect(fix("creat a clas for the inventry manaegr")).toBe("create a class for the inventory manager");
    expect(fix("renmae gravty")).toBe("rename gravity");
    expect(fix("write some tets")).toBe("write some test");
    expect(fix("fx the eror")).toBe("fix the error");
  });

  it("leaves known words, identifiers and code alone", () => {
    expect(fix("rename plyerSpeed to `xyzz` and book a table")).toBe("rename plyerspeed to xyzz and book a table");
  });

  it("applies confusion rules and reports every correction", () => {
    const { corrections } = weighted.correct(tokenize("find were the methd is used"));
    expect(corrections).toEqual([
      { from: "were", to: "where", cost: 0, source: "confusion" },
      { from: "methd", to: "method", cost: 1, source: "edit" },
    ]);
  });

  it("does not correct words given as names", () => {
    const tokens = tokenize("a class called Flobber flobber");
    const { tokens: out } = weighted.correct(tokens, new Set([3, 4]));
    expect(out[4]!.norm).toBe("flobber");
  });

  it("levenshtein mode uses unit costs and no project words", () => {
    const plain = createSpellingCorrector({ mode: "levenshtein", confusionSets: false, phonetic: false, lexiconWords: lexiconWordsFor(), generalWords: GENERAL_WORDS });
    expect(plain.correct(tokenize("creat a functoin")).tokens.map((t) => t.norm)).toEqual(["create", "a", "function"]);
    expect(plain.correct(tokenize("were is it")).corrections).toEqual([]);
  });
});
