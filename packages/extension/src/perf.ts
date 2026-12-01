/** Timing marks for ADR 0006. Pure: no vscode import, unit-testable. */
export type MarkName =
  | "moduleStart"
  | "moduleEnd"
  | "activateStart"
  | "activateEnd"
  | "sidebarResolveStart"
  | "sidebarReady"
  | "initStart"
  | "initEnd";

export interface PerfSnapshot {
  readonly marks: Readonly<Partial<Record<MarkName, number>>>;
  /** Bundle banner → bundle footer: evaluating Koda's own code. */
  readonly moduleEvalMs: number | null;
  /** Bundle footer → first line of activate(): time spent by VS Code, not by Koda. */
  readonly hostGapMs: number | null;
  /** First line of activate() → just before it returns. */
  readonly activateMs: number | null;
  /** resolveWebviewView() → webview script posted `ready`. */
  readonly sidebarReadyMs: number | null;
  /** Background initialization start → end. */
  readonly backgroundInitMs: number | null;
  /** Must always be false: initialization may not start before activate() has returned. */
  readonly initStartedDuringActivate: boolean;
}

export class PerfMarks {
  readonly #marks = new Map<MarkName, number>();

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** Records a mark once; later calls for the same name are ignored (first occurrence wins). */
  mark(name: MarkName, at: number = this.now()): void {
    if (!this.#marks.has(name)) this.#marks.set(name, at);
  }

  snapshot(): PerfSnapshot {
    const m: Partial<Record<MarkName, number>> = Object.fromEntries(this.#marks);
    const span = (from: MarkName, to: MarkName): number | null => {
      const a = m[from];
      const b = m[to];
      return a === undefined || b === undefined ? null : Math.round((b - a) * 1000) / 1000;
    };
    return {
      marks: m,
      moduleEvalMs: span("moduleStart", "moduleEnd"),
      hostGapMs: span("moduleEnd", "activateStart"),
      activateMs: span("activateStart", "activateEnd"),
      sidebarReadyMs: span("sidebarResolveStart", "sidebarReady"),
      backgroundInitMs: span("initStart", "initEnd"),
      initStartedDuringActivate:
        m.initStart !== undefined && (m.activateEnd === undefined || m.initStart < m.activateEnd),
    };
  }
}
