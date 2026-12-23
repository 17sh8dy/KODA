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
| `create a class Boss that extends Enemy` | Writes the outline, with the required members and imports |
| `create a scene with lights and orbit controls` | Writes a complete Three.js scene |
| `add orbit controls` | Adds them to the scene in your open file |
| `write a debounce function` | Writes a ready-made, tested helper |
| `save this as a snippet called enemy` | Remembers the selected code, or the function or class at your cursor |
| `add enemy`, `add enemy called Boss` | Puts your snippet into any project, with the package imports it needs |
| `my snippets`, `delete snippet enemy` | Lists or removes your snippets |
| `fix this error` | Fixes the compiler error at your cursor, or asks when there are several ways |
| `fix all errors in this file` | Fixes what has one clear fix and lists the rest; `in the project` works too |
| `add the missing imports` | Adds only the imports |
| `create a class Inventory with a field size: number and a method clear()` | Makes all of it as one change |
| `create an enum Color with Red, Green and Blue` | Writes the enum; interfaces work too |
| `write tests for clamp` | Outlines a test file with the cases to cover |
| `add a method reload(amount: number) to Player` | Adds the method to the class, in your project's style |
| `add a field armor: number = 10 to Player` | Adds the field next to the others |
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
- KODA can create classes, interfaces, enums, functions, methods, fields and test outlines, rename and delete symbols, and fix compiler errors. Other changes are not supported yet.
- New methods and functions are outlines. Their bodies throw an error until you write the logic; KODA does not invent it, except for the ready-made pieces it knows: Three.js scenes, lights, shapes, controls, model loading and click detection, and common helpers such as debounce, clamp, shuffle and retry. It fixes errors the compiler reports, and can't tell whether working code does what you meant. Test outlines are to-do lists for the same reason.
- A snippet holds only the code you saved. If it uses other code from its project, KODA tells you when you save it, and the preview shows the errors where that code is missing.
- Plain-language requests can be misinterpreted. Always review a preview's target and changes before applying.

## Privacy

KODA operates locally and does not send your source code to an AI service. It does not require an AI model. Your snippets are stored in one file in VS Code's own folder on your computer and are not synced or sent anywhere.

## License

© 2026 Nova. Licensed under the Apache License, Version 2.0.

See the LICENSE file for details.

---

**KODA by Nova. Your code, your machine, your control.**
