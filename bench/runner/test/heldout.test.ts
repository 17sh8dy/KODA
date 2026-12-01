import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HeldoutGuardError, resolveHeldoutDir } from "../src/index.js";
import { tempDir } from "./helpers.js";

describe("resolveHeldoutDir", () => {
  const base = { requested: true, dirFlag: undefined, dirEnv: undefined };

  it("refuses unless explicitly requested", () => {
    const outside = tempDir();
    const repo = tempDir();
    expect(() => resolveHeldoutDir({ ...base, requested: false, dirFlag: outside, repoRoot: repo })).toThrow(
      /explicit --heldout/,
    );
  });

  it("refuses without a configured location", () => {
    expect(() => resolveHeldoutDir({ ...base, repoRoot: tempDir() })).toThrow(/No held-out location/);
  });

  it("refuses a location that does not exist", () => {
    const repo = tempDir();
    expect(() => resolveHeldoutDir({ ...base, dirFlag: join(repo, "..", "does-not-exist-koda"), repoRoot: repo })).toThrow(
      HeldoutGuardError,
    );
  });

  it("refuses the repository itself and directories inside it", () => {
    const repo = tempDir({ "heldout/a.jsonl": "" });
    expect(() => resolveHeldoutDir({ ...base, dirFlag: repo, repoRoot: repo })).toThrow(/inside the repository/);
    expect(() => resolveHeldoutDir({ ...base, dirFlag: join(repo, "heldout"), repoRoot: repo })).toThrow(
      /inside the repository/,
    );
  });

  it("refuses a link outside the repository that points into it", () => {
    const repo = tempDir();
    mkdirSync(join(repo, "data"));
    const elsewhere = tempDir();
    const link = join(elsewhere, "link");
    symlinkSync(join(repo, "data"), link, "junction");
    expect(() => resolveHeldoutDir({ ...base, dirFlag: link, repoRoot: repo })).toThrow(/inside the repository/);
  });

  it("does not treat a sibling with a shared name prefix as inside", () => {
    const parent = tempDir();
    mkdirSync(join(parent, "repo"));
    mkdirSync(join(parent, "repo-heldout"));
    expect(() =>
      resolveHeldoutDir({ ...base, dirFlag: join(parent, "repo-heldout"), repoRoot: join(parent, "repo") }),
    ).not.toThrow();
  });

  it("accepts an outside directory; the flag takes precedence over the environment", () => {
    const repo = tempDir();
    const fromFlag = tempDir();
    const fromEnv = tempDir();
    const resolved = resolveHeldoutDir({ requested: true, dirFlag: fromFlag, dirEnv: fromEnv, repoRoot: repo });
    expect(resolved.toLowerCase()).toContain(fromFlag.split(/[\\/]/).pop()!.toLowerCase());
    expect(resolveHeldoutDir({ requested: true, dirFlag: undefined, dirEnv: fromEnv, repoRoot: repo }).toLowerCase()).toContain(
      fromEnv.split(/[\\/]/).pop()!.toLowerCase(),
    );
  });
});
