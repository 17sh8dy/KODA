# KODA

**Understand, navigate, and safely modify your TypeScript and JavaScript projects using plain language.**

KODA is a local-first TypeScript and JavaScript development tool built by Nova. It lets you ask questions about your code in plain language and perform code operations without relying on an AI model.

Powered by the TypeScript compiler, KODA analyzes your actual project structure, understands symbol relationships, and helps you navigate and modify your code. Everything runs locally on your machine. Your source code stays yours.

Open a folder containing TypeScript or JavaScript files, select the **KODA** icon in the activity bar, and start asking.

| Ask | What happens |
| :--- | :--- |
| `find usages of takeDamage` | Lists every place it is used |
| `where is Player defined` | Finds the definition, with one-click navigation |
| `explain this` | Describes the symbol at your cursor |
| `explain this error` | Explains the compiler error on the current line |
| `rename speed to moveSpeed` | Previews changes across files before applying |
| `delete formatTime` | Offers deletion only when nothing uses it and no errors would result |

## Safety

KODA is designed around controlled, reviewable changes.

- **Preview before applying:** Nothing is written until you press **Apply**.
- **Review every change:** Each preview shows the resolved target, per-file differences, and whether compiler errors would be introduced.
- **Undo support:** Reverse changes using **Undo** on the card, **KODA: Undo Last Change**, or the editor's own undo.
- **Change detection:** KODA refuses to apply changes if files have unsaved modifications or have changed since the preview was created.
- **No execution:** KODA never runs your code, installs packages, or executes Git commands.

## Limits

- TypeScript (`.ts`, `.tsx`, `.mts`, `.cts`) and JavaScript (`.js`, `.jsx`, `.mjs`, `.cjs`) only.
- JavaScript carries less type information. When a name is used on a value whose type is unknown, KODA can't tell what it refers to: a rename lists those places for you to check, and a delete is refused.
- If the project has a `tsconfig.json`, JavaScript files are included only when it sets `allowJs` or `checkJs`.
- Minified files, and JavaScript files over 1 MB, are skipped.
- Supports the first workspace folder only.
- Code modifications are limited to rename and delete operations.
- KODA does not generate or write new code.
- Plain-language requests can be misinterpreted. Always review a preview's target and changes before applying.

## Privacy

KODA operates locally and does not send your source code to an AI service. It does not require an AI model.

## License

© 2026 Nova. Licensed under the Apache License, Version 2.0.

See the LICENSE file for details.

---

**KODA by Nova. Your code, your machine, your control.**
