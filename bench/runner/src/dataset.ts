import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isIntentLabel, type IntentLabel } from "./labels.js";
import { sha256 } from "./hash.js";

export interface InstructionExample {
  readonly id: string;
  readonly text: string;
  readonly intent: IntentLabel;
  readonly tags?: readonly string[];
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

const ALLOWED_KEYS = new Set(["id", "text", "intent", "tags"]);

/** Validates one parsed JSONL record. Returns error messages (empty when valid). */
export function validateExample(value: unknown): string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return ["record must be a JSON object"];
  const record = value as Record<string, unknown>;
  const errors: string[] = [];
  for (const key of Object.keys(record)) {
    if (!ALLOWED_KEYS.has(key)) errors.push(`unknown field "${key}"`);
  }
  for (const key of ["id", "text"] as const) {
    if (typeof record[key] !== "string" || (record[key] as string).trim() === "") {
      errors.push(`"${key}" must be a non-empty string`);
    }
  }
  if (typeof record.intent !== "string" || !isIntentLabel(record.intent)) {
    errors.push(`"intent" must be one of the labels in bench/runner/src/labels.ts`);
  }
  if (record.tags !== undefined) {
    if (!Array.isArray(record.tags) || !record.tags.every((t) => typeof t === "string" && t !== "")) {
      errors.push(`"tags" must be an array of non-empty strings`);
    }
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
