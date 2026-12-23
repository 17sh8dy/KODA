# Changelog

## 0.6.0

- Save your own code and reuse it in any project: select it, or click inside a function or class, and ask `save this as a snippet called enemy`. Then ask `add enemy`, or `add enemy called Boss` to give it another name.
- Snippets bring the package imports they need, follow the indentation of the project, and go through the same preview, Apply and Undo as every other change. Methods go into a class (`add heal to Player`), loose lines go to your cursor.
- `my snippets` lists them, `delete snippet enemy` removes one, and `replace snippet enemy with this` updates one.
- Snippets stay on your computer.

## 0.5.1

- Projects split into packages now use each package's own `tsconfig.json`: JSX, type packages, libraries and short import names such as `@/components`. Before, KODA could report thousands of errors there that were not real.
- Find, rename and fix follow symbols from one package to another, also when a package is imported through its build output.
- Files that no package checks, such as tests, no longer count as project errors. Ask about one while it is open and KODA still looks at it.
- `import "./style.css"` is no longer reported as an error unless your settings ask for that check.

## 0.5.0

- Ready-made Three.js code: `create a scene with lights, a cube and orbit controls` writes a complete, working scene.
- `add lights`, `add orbit controls`, `add a sphere called ball` and `add resize handling` go right below the scene, camera and renderer in your open file. Without those, you get a function instead.
- `add a model loader` and `add click detection` for `.glb` models and clicked objects.
- Ready-made helpers: debounce, throttle, sleep, clamp, lerp, map range, random integer, shuffle, chunk, group by, retry, fetch JSON and an event emitter. For example, `write a debounce function`.
- This code is complete, not a placeholder. It was written and tested by hand, and it follows your project's style. JavaScript gets documentation comments instead of types.
- If Three.js is missing from your project, KODA tells you what to install.
- Every request has a button that puts its text back in the box, to change it or send it again.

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
