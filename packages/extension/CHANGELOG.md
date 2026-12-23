# Changelog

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
