# Changelog

## 0.4.0

- KODA can fix compiler errors: click one and type `fix this error`. It covers missing imports, misspelled names, missing `await` and `async`, missing class members, `super()` calls and more.
- `fix all errors in this file` (or `in the project`) fixes everything that has one clear fix as a single change, and lists what is left for you.
- `add the missing imports` and `fix the typos` do only that.
- Every fix is tried in memory first. It is only offered when its error is gone, and the preview shows any problem it brings to light.
- When there are several ways to fix an error, KODA asks and you click one. When there is no safe fix, it says so and explains what usually helps.
- In JavaScript, KODA adds `require` or `import`, whichever the file uses.

## 0.3.0

- KODA can write code: create classes, interfaces, enums and functions, and add methods and fields, always with a preview first.
- Several creations fit in one request, with one preview and one undo: `create a class Inventory with a field size: number and a method clear()`.
- `write tests for <name>` outlines tests in your framework (Vitest, Jest, Mocha or node:test), with cases read from the code.
- Types and values can be typed out, as in `add a method reload(amount: number): boolean to Player`.
- A class that extends or implements something gets the required members and imports.
- New code follows the project's indentation, quotes, semicolons, file names and module style. In JavaScript, types become documentation comments.
- Creating a file can be undone. Undo refuses if the file was edited since.
- Bodies are placeholders that throw an error until you write them.

## 0.2.1

- Redesigned sidebar: one clear answer per request, results grouped by file, and a simpler change card.
- How KODA read a request, including its confidence, now sits under "How KODA read this".
- Status light, progress indicator and gentle motion that follows your reduced-motion setting.
- The input grows as you type, and the Up arrow brings back your last request.

## 0.2.0

- JavaScript support: `.js`, `.jsx`, `.mjs` and `.cjs`, in JavaScript-only and mixed projects.
- Follows CommonJS: usages and renames continue through `module.exports`, `exports.name` and `require`.
- Recognizes fields set with `this.name = ...` and methods added with `Name.prototype.method = ...`.
- Lists places that use a name on a value of unknown type. A rename warns about them; a delete is refused.
- Warns when HTML, Vue, Svelte or Astro files mention a name being renamed or deleted.
- "Explain" now describes arrow functions stored in variables, and counts calls made from top-level code.
- New files that `tsconfig.json` excludes no longer join the project until restart.

## 0.1.2

- A name typed with its exact capitalization now wins: `Player` no longer asks whether you meant `player`.
- Clarification choices no longer repeat the same question when clicked.

## 0.1.1

- Added links to the source code and issue tracker.

## 0.1.0

- Find usages, go to definition, explain code and explain compiler errors.
- Rename and delete symbols with diff preview, compiler check, approval and undo.
