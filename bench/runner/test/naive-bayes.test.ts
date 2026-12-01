import { describe, expect, it } from "vitest";
import { features, trainNaiveBayes } from "../src/baselines/naive-bayes.js";

describe("naive Bayes baseline", () => {
  const model = trainNaiveBayes([
    { text: "create a class", label: "create_class" },
    { text: "make a new class", label: "create_class" },
    { text: "find usages of x", label: "find_usages" },
    { text: "where is x used", label: "find_usages" },
  ]);

  it("extracts word and character-trigram features", () => {
    expect(features("Ab cd")).toEqual(["w:ab", "w:cd", "c:^ab", "c:ab$", "c:^cd", "c:cd$"]);
  });

  it("classifies by learned features, including misspellings via trigrams", () => {
    expect(model.predict("build a class").label).toBe("create_class");
    expect(model.predict("find all usages").label).toBe("find_usages");
    expect(model.predict("creat a clas").label).toBe("create_class");
  });

  it("is deterministic and returns calibrated-looking posteriors", () => {
    const a = model.predict("where is it used");
    expect(model.predict("where is it used")).toEqual(a);
    expect(a.posterior).toBeGreaterThan(0.5);
    expect(a.posterior).toBeLessThanOrEqual(1);
    expect(a.margin).toBeGreaterThanOrEqual(0);
  });
});
