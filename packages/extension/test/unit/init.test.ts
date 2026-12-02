import { describe, expect, it } from "vitest";
import { runBackgroundInit } from "../../src/background/init.js";

describe("runBackgroundInit", () => {
  it("runs the work, returns its value and reports status", async () => {
    const statuses: string[] = [];
    await expect(runBackgroundInit({ isCancellationRequested: false }, (s) => statuses.push(s), () => 42)).resolves.toEqual({
      outcome: "completed",
      value: 42,
    });
    expect(statuses).toEqual(["Initializing…"]);
  });

  it("awaits asynchronous work", async () => {
    await expect(runBackgroundInit({ isCancellationRequested: false }, () => {}, async () => "indexed")).resolves.toEqual({
      outcome: "completed",
      value: "indexed",
    });
  });

  it("stops before doing the work when cancelled", async () => {
    const statuses: string[] = [];
    const token = { isCancellationRequested: false };
    let ran = false;
    const pending = runBackgroundInit(token, (s) => statuses.push(s), () => (ran = true));
    token.isCancellationRequested = true;
    await expect(pending).resolves.toEqual({ outcome: "cancelled" });
    expect(ran).toBe(false);
    expect(statuses).toEqual(["Initializing…", "Initialization cancelled"]);
  });

  it("never runs the work synchronously", () => {
    let ran = false;
    void runBackgroundInit({ isCancellationRequested: false }, () => {}, () => (ran = true));
    expect(ran).toBe(false);
  });
});
