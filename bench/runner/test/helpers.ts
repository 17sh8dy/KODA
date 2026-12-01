import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach } from "vitest";

export const REPO_ROOT = resolve(import.meta.dirname, "..", "..", "..");

const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A fresh temporary directory outside the repository, removed after each test. */
export function tempDir(files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "koda-bench-"));
  temps.push(root);
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

export const jsonl = (...records: object[]): string => records.map((r) => JSON.stringify(r)).join("\n") + "\n";
