/** How new code should be written to match the project: used by generated code and by fixes. */
import type { Conventions } from "@koda/core";
import ts from "typescript";

const JS = /\.(?:[cm]?js|jsx)$/;

interface StyleContext {
  readonly projectFiles: ReadonlySet<string>;
  readonly read: (file: string) => string | undefined;
  readonly conventions: () => Conventions;
}

export interface Style {
  readonly unit: string;
  readonly newLine: string;
  readonly semi: string;
  readonly js: boolean;
  readonly format: ts.FormatCodeSettings;
  readonly preferences: ts.UserPreferences;
}

export function createStyles(project: StyleContext): (file: string, base: string | undefined) => Style {
  function styleOf(file: string, base: string | undefined): Style {
    const c = project.conventions();
    const sample = base ?? project.read([...project.projectFiles][0] ?? "") ?? "";
    const newLine = sample.includes("\r\n") ? "\r\n" : "\n";
    const unit = c.indentation === "tabs" ? "\t" : c.indentation === "4 spaces" ? "    " : "  ";
    return {
      unit,
      newLine,
      semi: c.semicolons === "never" ? "" : ";",
      js: JS.test(file),
      format: {
        ...ts.getDefaultFormatCodeSettings(newLine),
        indentSize: unit === "\t" ? 4 : unit.length,
        tabSize: unit === "\t" ? 4 : unit.length,
        convertTabsToSpaces: unit !== "\t",
        semicolons: c.semicolons === "never" ? ts.SemicolonPreference.Remove : ts.SemicolonPreference.Ignore,
      },
      preferences: {
        quotePreference: c.quotes === "single" ? "single" : "double",
        includeCompletionsForModuleExports: true,
        ...importHabits(),
      },
    };
  }

  /** How the project's own relative imports are written. */
  function importHabits(): ts.UserPreferences {
    let js = 0;
    let ts_ = 0;
    let bare = 0;
    let typeOnly = false;
    for (const file of project.projectFiles) {
      const text = project.read(file) ?? "";
      typeOnly ||= /^import type\b/m.test(text);
      for (const match of text.matchAll(/\bfrom\s+["']\.{1,2}\/[^"']*["']/g)) {
        if (/\.[cm]?jsx?["']$/.test(match[0])) js++;
        else if (/\.[cm]?tsx?["']$/.test(match[0])) ts_++;
        else bare++;
      }
    }
    return {
      ...(js + ts_ > bare ? { importModuleSpecifierEnding: "js" as const } : {}),
      ...(typeOnly ? { preferTypeOnlyAutoImports: true } : {}),
    };
  }

  return styleOf;
}
