import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { SymbolEntry, Vocabulary } from "@koda/core";
import { sha256 } from "./hash.js";

const KINDS = new Set(["class", "interface", "function", "method", "field", "variable", "type", "file"]);

export interface LoadedVocabularies {
  readonly byId: ReadonlyMap<string, Vocabulary>;
  readonly files: readonly { readonly name: string; readonly path: string; readonly sha256: string }[];
}

/** Loads fixture vocabularies (`<id>.json`: `{ "symbols": [...] }`), validating every symbol. */
export function loadVocabularies(dir: string): LoadedVocabularies {
  const byId = new Map<string, Vocabulary>();
  const files = [];
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".json")).sort()) {
    const path = join(dir, name);
    const content = readFileSync(path, "utf8");
    const id = basename(name, ".json");
    const parsed = JSON.parse(content) as { symbols?: unknown };
    if (!Array.isArray(parsed.symbols)) throw new Error(`${name}: "symbols" must be an array`);
    const seen = new Set<string>();
    const symbols = parsed.symbols.map((s: unknown, i: number): SymbolEntry => {
      const sym = s as Record<string, unknown>;
      if (typeof sym.name !== "string" || !/^[A-Za-z_$][\w$]*$/.test(sym.name)) {
        throw new Error(`${name}: symbols[${i}].name must be an identifier`);
      }
      if (typeof sym.kind !== "string" || !KINDS.has(sym.kind)) throw new Error(`${name}: symbols[${i}].kind invalid`);
      const qualified = typeof sym.container === "string" ? `${sym.container}.${sym.name}` : sym.name;
      if (seen.has(qualified)) throw new Error(`${name}: duplicate symbol ${qualified}`);
      seen.add(qualified);
      return sym as unknown as SymbolEntry;
    });
    byId.set(id, { id, symbols });
    files.push({ name, path, sha256: sha256(content) });
  }
  return { byId, files };
}
