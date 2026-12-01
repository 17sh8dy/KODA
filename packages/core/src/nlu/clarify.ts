/** Concrete clarification questions (ADR 0004): ask with choices instead of guessing. */
import type { OperationSignature } from "./lexicon/signatures.js";
import type { Clarification, InterpretedStep } from "./types.js";

export interface ClarifyInput {
  readonly steps: readonly InterpretedStep[];
  readonly unresolved: readonly string[];
  readonly lowConfidence: boolean;
  readonly signatures: ReadonlyMap<string, OperationSignature>;
}

const phrase = (op: string | undefined, signatures: ReadonlyMap<string, OperationSignature>) =>
  (op && signatures.get(op)?.phrase) ?? op ?? "do that";

export function clarify(input: ClarifyInput): Clarification {
  const { steps, unresolved, signatures } = input;
  if (steps.length === 0) {
    return { question: "I couldn't tell what you'd like me to do. Could you rephrase it?", choices: [] };
  }
  if (unresolved.includes("request")) {
    return { question: "Part of this request is something I can't do. Which part should I handle?", choices: steps.map((s) => phrase(s.operation, signatures)) };
  }
  for (const key of unresolved) {
    const [stepId, slotName] = key.split(".");
    const step = steps.find((s) => s.id === stepId);
    if (!step || !slotName) continue;
    const action = phrase(step.operation, signatures);
    const slot = step.slots[slotName];
    if (slot?.kind === "symbol") {
      if (slot.candidates.length > 0) {
        return { question: `Which "${slot.text}" do you mean (to ${action})?`, choices: slot.candidates.slice(0, 3).map((c) => c.qualifiedName) };
      }
      return { question: `I couldn't find "${slot.text}" in this project. Which symbol did you mean (to ${action})?`, choices: [] };
    }
    if (slot?.kind === "editor") {
      return { question: `Nothing is selected. Which ${slot.ref === "file" ? "file" : "symbol"} do you mean?`, choices: [] };
    }
    if (slotName === "newName") return { question: "What should the new name be?", choices: [] };
    if (slotName === "target") return { question: `Which symbol should I use to ${action}?`, choices: [] };
    if (slotName === "purpose") return { question: "What should it do?", choices: [] };
  }
  const step = steps.reduce((a, b) => (b.margin < a.margin || b.score < a.score ? b : a));
  const choices = [phrase(step.operation, signatures), ...(step.runnerUp ? [phrase(step.runnerUp, signatures)] : [])];
  return { question: choices.length > 1 ? `Do you want me to ${choices[0]} or ${choices[1]}?` : `Do you want me to ${choices[0]}?`, choices };
}
