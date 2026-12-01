import { describe, expect, it } from "vitest";
import { runBackgroundInit } from "../../src/background/init.js";

describe("runBackgroundInit", () => {
  it("completes and reports status", async () => {
    const statuses: string[] = [];
    await expect(runBackgroundInit({ isCancellationRequested: false }, (s) => statuses.push(s))).resolves.toBe(
      "completed",
    );
    expect(statuses).toEqual(["Initializing…", "Ready"]);
  });

  it("stops when cancelled", async () => {
    const statuses: string[] = [];
    const token = { isCancellationRequested: false };
    const pending = runBackgroundInit(token, (s) => statuses.push(s));
    token.isCancellationRequested = true;
    await expect(pending).resolves.toBe("cancelled");
    expect(statuses).toEqual(["Initializing…", "Initialization cancelled"]);
  });

  it("never runs to completion synchronously", () => {
    const statuses: string[] = [];
    void runBackgroundInit({ isCancellationRequested: false }, (s) => statuses.push(s));
    expect(statuses).toEqual(["Initializing…"]);
  });
});
