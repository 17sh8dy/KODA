import type { Effect } from "../operations/types.js";

export type Disposition = "execute" | "preview" | "clarify" | "refuse";

export type ReasonCode =
  | "unsupported_request"
  | "contradiction"
  | "unresolved_slots"
  | "low_confidence"
  | "narrow_margin"
  | "write_requires_approval"
  | "read_only";

export interface Reason {
  readonly code: ReasonCode;
  readonly detail?: string;
}

/** What the understanding stage knows about its interpretation of a request. */
export interface Assessment {
  /** Confidence in the top interpretation, in [0, 1]. */
  readonly confidence: number;
  /** Top score minus runner-up score, in [0, 1]. Use 1 when there is no alternative. */
  readonly margin: number;
  /** Required slots that could not be resolved (e.g. an unknown symbol). */
  readonly unresolvedSlots: readonly string[];
  /** Mutually incompatible requirements detected in the request. */
  readonly contradictions: readonly string[];
  /** The request is outside what Koda handles (e.g. not about code). */
  readonly unsupported: boolean;
  readonly effect: Effect;
}

export interface PolicyConfig {
  readonly version: string;
  readonly minConfidence: number;
  readonly minMargin: number;
}

export interface Decision {
  readonly disposition: Disposition;
  readonly reasons: readonly Reason[];
}

/** Initial conservative thresholds; Phase 1 calibrates them on the dev set only (ADR 0004). */
export const DEFAULT_POLICY_CONFIG: PolicyConfig = Object.freeze({
  version: "0.1.0",
  minConfidence: 0.8,
  minMargin: 0.15,
});

/**
 * Maps an assessment to a disposition (ADR 0004).
 * Invariant: a `write` effect never yields `execute`.
 */
export function decide(assessment: Assessment, config: PolicyConfig = DEFAULT_POLICY_CONFIG): Decision {
  assertUnit("confidence", assessment.confidence);
  assertUnit("margin", assessment.margin);
  assertUnit("minConfidence", config.minConfidence);
  assertUnit("minMargin", config.minMargin);
  if (assessment.effect !== "read" && assessment.effect !== "write") {
    throw new RangeError(`Invalid effect "${String(assessment.effect)}"`);
  }

  if (assessment.unsupported) {
    return { disposition: "refuse", reasons: [{ code: "unsupported_request" }] };
  }
  if (assessment.contradictions.length > 0) {
    return {
      disposition: "refuse",
      reasons: assessment.contradictions.map((detail) => ({ code: "contradiction", detail })),
    };
  }

  const clarify: Reason[] = [];
  if (assessment.unresolvedSlots.length > 0) {
    clarify.push({ code: "unresolved_slots", detail: assessment.unresolvedSlots.join(", ") });
  }
  if (assessment.confidence < config.minConfidence) {
    clarify.push({ code: "low_confidence", detail: `${assessment.confidence} < ${config.minConfidence}` });
  }
  if (assessment.margin < config.minMargin) {
    clarify.push({ code: "narrow_margin", detail: `${assessment.margin} < ${config.minMargin}` });
  }
  if (clarify.length > 0) return { disposition: "clarify", reasons: clarify };

  if (assessment.effect === "write") {
    return { disposition: "preview", reasons: [{ code: "write_requires_approval" }] };
  }
  return { disposition: "execute", reasons: [{ code: "read_only" }] };
}

function assertUnit(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${name} must be a finite number in [0, 1], got ${value}`);
  }
}
