import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DISPOSITIONS, isIntentLabel, type ExpectedDisposition, type IntentLabel } from "./labels.js";
import { sha256 } from "./hash.js";

/** One gold step. Slot values are strings; see docs/heldout-dataset.md for conventions. */
export interface GoldStep {
  readonly operation: IntentLabel;
  readonly slots?: Readonly<Record<string, string>>;
}

export interface ExampleContext {
  /** Fixture vocabulary id (bench/fixtures/vocabularies/<id>.json). */
  readonly vocabulary?: string;
  /** Qualified name of the selected symbol. */
  readonly selection?: string;
  readonly file?: string;
}

/** Dataset format v2 (v1 records — id, text, intent, tags — remain valid). */
export interface InstructionExample {
  readonly id: string;
  readonly text: string;
  readonly intent: IntentLabel;
  readonly tags?: readonly string[];
  readonly steps?: readonly GoldStep[];
  readonly context?: ExampleContext;
  readonly expect?: ExpectedDisposition;
}

export interface DatasetFile {
  /** Absolute path (never written to held-out records). */
  readonly path: string;
  readonly name: string;
  readonly sha256: string;
}

export interface Dataset {
  readonly files: readonly DatasetFile[];
  readonly examples: readonly InstructionExample[];
}

const ALLOWED_KEYS = new Set(["id", "text", "intent", "tags", "steps", "context", "expect"]);
const CONTEXT_KEYS = new Set(["vocabulary", "selection", "file"]);
const STEP_KEYS = new Set(["operation", "slots"]);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** Validates one parsed JSONL record. Returns error messages (empty when valid). */
export function validateExample(value: unknown): string[] {
  if (!isRecord(value)) return ["record must be a JSON object"];
  const errors: string[] = [];
  for (const key of Object.keys(value)) {
    if (!ALLOWED_KEYS.has(key)) errors.push(`unknown field "${key}"`);
  }
  for (const key of ["id", "text"] as const) {
    if (!nonEmpty(value[key])) errors.push(`"${key}" must be a non-empty string`);
  }
  const intent = value.intent;
  if (typeof intent !== "string" || !isIntentLabel(intent)) {
    errors.push(`"intent" must be one of the labels in bench/runner/src/labels.ts`);
  }
  if (value.tags !== undefined && !(Array.isArray(value.tags) && value.tags.every(nonEmpty))) {
    errors.push(`"tags" must be an array of non-empty strings`);
  }
  if (value.expect !== undefined && !(DISPOSITIONS as readonly unknown[]).includes(value.expect)) {
    errors.push(`"expect" must be one of ${DISPOSITIONS.join(", ")}`);
  }
  if (value.context !== undefined) {
    if (!isRecord(value.context)) errors.push(`"context" must be an object`);
    else {
      for (const [k, v] of Object.entries(value.context)) {
        if (!CONTEXT_KEYS.has(k)) errors.push(`unknown context field "${k}"`);
        else if (!nonEmpty(v)) errors.push(`context.${k} must be a non-empty string`);
      }
    }
  }
  if (value.steps !== undefined) {
    if (!Array.isArray(value.steps) || value.steps.length === 0) {
      errors.push(`"steps" must be a non-empty array`);
    } else {
      value.steps.forEach((step: unknown, i) => {
        if (!isRecord(step)) return errors.push(`steps[${i}] must be an object`);
        for (const k of Object.keys(step)) if (!STEP_KEYS.has(k)) errors.push(`unknown field steps[${i}].${k}`);
        if (typeof step.operation !== "string" || !isIntentLabel(step.operation) || step.operation === "unsupported") {
          errors.push(`steps[${i}].operation must be an operation label`);
        }
        if (step.slots !== undefined) {
          if (!isRecord(step.slots) || !Object.values(step.slots).every(nonEmpty)) {
            errors.push(`steps[${i}].slots must map slot names to non-empty strings`);
          }
        }
        return undefined;
      });
      const first = value.steps[0] as Record<string, unknown> | undefined;
      if (isRecord(first) && first.operation !== intent) errors.push(`"intent" must equal steps[0].operation`);
    }
  }
  if (intent === "unsupported") {
    if (value.steps !== undefined) errors.push(`unsupported examples must not have steps`);
    if (value.expect !== undefined && value.expect !== "refuse") errors.push(`unsupported examples expect "refuse"`);
  }
  return errors;
}

export class DatasetError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Invalid dataset:\n  ${problems.join("\n  ")}`);
  }
}

/**
 * Loads every `*.jsonl` file in `dir` (sorted by name for determinism) and validates it.
 * Error messages identify file and line but never quote example contents.
 */
export function loadDataset(dir: string): Dataset {
  const names = readdirSync(dir).filter((n) => n.endsWith(".jsonl")).sort();
  if (names.length === 0) throw new DatasetError([`no .jsonl files in ${dir}`]);

  const files: DatasetFile[] = [];
  const examples: InstructionExample[] = [];
  const problems: string[] = [];
  const seenIds = new Set<string>();

  for (const name of names) {
    const path = join(dir, name);
    const content = readFileSync(path, "utf8");
    files.push({ path, name, sha256: sha256(content) });

    content.split("\n").forEach((line, index) => {
      if (line.trim() === "") return;
      const where = `${name}:${index + 1}`;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        problems.push(`${where}: not valid JSON`);
        return;
      }
      const errors = validateExample(parsed);
      if (errors.length > 0) {
        problems.push(...errors.map((e) => `${where}: ${e}`));
        return;
      }
      const example = parsed as InstructionExample;
      if (seenIds.has(example.id)) problems.push(`${where}: duplicate id`);
      seenIds.add(example.id);
      examples.push(example);
    });
  }

  if (problems.length > 0) throw new DatasetError(problems);
  return { files, examples };
}
