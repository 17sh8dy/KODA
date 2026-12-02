import { join, resolve } from "node:path";
import { APPROACHES, createInterpreter, executeReadOnly } from "@koda/core";
import { describe, expect, it } from "vitest";
import { createTsProject } from "../src/index.js";

const REPO = resolve(import.meta.dirname, "..", "..", "..");
const game = createTsProject(join(REPO, "bench", "fixtures", "projects", "game"));
const koda = createInterpreter({ config: APPROACHES.shipped, vocabulary: game.vocabulary() });
const run = (text: string, cursor: { file?: string; line?: number; column?: number } = {}) => {
  const selection = cursor.file && cursor.line ? game.symbolAt(cursor.file, cursor.line, cursor.column ?? 1) : undefined;
  return executeReadOnly(koda.interpret(text, { ...(selection ? { selection } : {}), ...(cursor.file ? { file: cursor.file } : {}) }), game, cursor);
};

describe("instruction → project model, end to end (game fixture)", () => {
  it("finds usages of a misspelled symbol name", () => {
    expect(run("find usages of plyerSpeed")).toEqual([
      expect.objectContaining({
        kind: "locations",
        title: "1 usage of `PlayerController.playerSpeed`",
        locations: [expect.objectContaining({ file: "src/player/PlayerController.ts", line: 14 })],
      }),
    ]);
  });

  it("goes to a definition described in words", () => {
    expect(run("where is the inventory manager defined")[0]).toMatchObject({
      kind: "locations",
      locations: [{ file: "src/inventory/InventoryManager.ts", line: 3, column: 14 }],
    });
  });

  it("explains the symbol under the cursor from compiler facts", () => {
    const [result] = run("what does this do", { file: "src/player/Player.ts", line: 14, column: 5 });
    expect(result).toMatchObject({ kind: "explanation", title: "Player.takeDamage" });
    if (result?.kind === "explanation") {
      expect(result.lines).toContain("It calls `calculateDamage` and `clamp`.");
      expect(result.lines).toContain("It is called by `Enemy.attack`.");
    }
  });

  it("reports that a clean file has no errors", () => {
    expect(run("explain the error in this file", { file: "src/player/Player.ts", line: 1 })[0]).toMatchObject({
      kind: "message",
      title: "No problems found",
    });
  });
});
