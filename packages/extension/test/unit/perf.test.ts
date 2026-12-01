import { describe, expect, it } from "vitest";
import { PerfMarks } from "../../src/perf.js";

describe("PerfMarks", () => {
  it("computes the separate durations from marks", () => {
    const perf = new PerfMarks();
    perf.mark("moduleStart", 10);
    perf.mark("moduleEnd", 11);
    perf.mark("activateStart", 12);
    perf.mark("activateEnd", 15.5);
    perf.mark("sidebarResolveStart", 100);
    perf.mark("sidebarReady", 130);
    perf.mark("initStart", 131);
    perf.mark("initEnd", 131.25);
    expect(perf.snapshot()).toMatchObject({
      moduleEvalMs: 1,
      hostGapMs: 1,
      activateMs: 3.5,
      sidebarReadyMs: 30,
      backgroundInitMs: 0.25,
      initStartedDuringActivate: false,
    });
  });

  it("reports missing spans as null", () => {
    const perf = new PerfMarks();
    perf.mark("activateStart", 1);
    expect(perf.snapshot()).toMatchObject({ moduleEvalMs: null, activateMs: null, sidebarReadyMs: null });
  });

  it("keeps the first occurrence of a mark", () => {
    const perf = new PerfMarks();
    perf.mark("sidebarReady", 5);
    perf.mark("sidebarReady", 9);
    expect(perf.snapshot().marks.sidebarReady).toBe(5);
  });

  it("uses the injected clock by default", () => {
    let t = 0;
    const perf = new PerfMarks(() => (t += 10));
    perf.mark("activateStart");
    perf.mark("activateEnd");
    expect(perf.snapshot().activateMs).toBe(10);
  });

  it("flags initialization that starts before activate() returns", () => {
    const during = new PerfMarks();
    during.mark("activateStart", 0);
    during.mark("initStart", 1);
    during.mark("activateEnd", 2);
    expect(during.snapshot().initStartedDuringActivate).toBe(true);

    const unfinished = new PerfMarks();
    unfinished.mark("initStart", 1);
    expect(unfinished.snapshot().initStartedDuringActivate).toBe(true);
  });
});
