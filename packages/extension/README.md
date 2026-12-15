# KODA

Ask for things about your TypeScript project in plain language. KODA uses the TypeScript compiler,
not an AI model, and nothing leaves your machine.

Open a folder with TypeScript files, click the **KODA** icon in the activity bar, and type.

| Ask | What happens |
|---|---|
| `find usages of takeDamage` | Lists every place it is used |
| `where is Player defined` | Shows the definition, one click to open it |
| `explain this` | Describes the symbol at your cursor |
| `explain this error` | Explains the compiler error on the current line |
| `rename speed to moveSpeed` | Shows a preview with diffs, then waits for **Apply** |
| `delete formatTime` | Offered only if nothing uses it and no errors would result |

## Safety

- Nothing is written until you press **Apply**. Every change shows the resolved target, a diff per
  file, and whether it would introduce compiler errors.
- Undo with **Undo** on the card, **KODA: Undo Last Change**, or the editor's own undo.
- KODA refuses if files are unsaved or changed after the preview was made.
- KODA never runs your code, installs packages or runs git.

## Limits

- TypeScript only (`.ts`, `.tsx`, `.mts`, `.cts`), first workspace folder only.
- The only changes are rename and delete. It does not write new code.
- It can misread a request. Check the title of a preview before applying it.

## License

© 2026 Nova. Licensed under the Apache License 2.0.
