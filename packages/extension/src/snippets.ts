import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseSnippets, writeSnippets, type Snippet } from "@koda/core";

/** The user's snippets, in one file in VS Code's own folder. Read every time: another window may have changed it. */
export class SnippetStore {
  readonly file: string;

  constructor(private readonly folder: string) {
    this.file = join(folder, "snippets.json");
  }

  async all(): Promise<Snippet[]> {
    let text: string;
    try {
      text = await readFile(this.file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const snippets = parseSnippets(text);
    if (!snippets) throw new Error(`The snippet file is damaged, so KODA left it alone: ${this.file}`);
    return snippets;
  }

  async save(snippet: Snippet): Promise<void> {
    await this.#write([...(await this.all()).filter((s) => !same(s.name, snippet.name)), snippet]);
  }

  async delete(name: string): Promise<void> {
    await this.#write((await this.all()).filter((s) => !same(s.name, name)));
  }

  /** Written next to the file first, so a crash can't leave half a file. */
  async #write(snippets: readonly Snippet[]): Promise<void> {
    await mkdir(this.folder, { recursive: true });
    const temporary = `${this.file}.${process.pid}.tmp`;
    await writeFile(temporary, writeSnippets([...snippets].sort((a, b) => a.name.localeCompare(b.name))), "utf8");
    await rename(temporary, this.file);
  }
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
