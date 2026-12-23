# ADR 0012 — JavaScript in the TypeScript project model

- Status: Accepted (2026-12-22)

## Context

The first step past TypeScript is JavaScript (`.js`, `.jsx`, `.mjs`, `.cjs`). The TypeScript compiler
already parses and infers types for it, so `@koda/lang-ts` is extended rather than adding a second
adapter. Two things are different. Many projects export through CommonJS, where the compiler's
reference and rename searches stop at `module.exports = { a }` and `exports.a = a`. And values are
often untyped, so some uses cannot be linked to a declaration at all.

## Decision

1. **Which files.** `tsconfig.json` wins and decides through `allowJs`/`checkJs`; otherwise
   `jsconfig.json`; otherwise the folder is scanned for both languages. Minified files, JavaScript
   next to a TypeScript file of the same name, and JavaScript over 1 MB are skipped.
2. **Symbols.** In addition to ADR 0010: `exports.name = …`, named classes and functions assigned to
   `module.exports`, `Name.prototype.member = …`, and fields that exist only as `this.name = …`.
   Variables holding a `require` call are imports, not symbols.
3. **Following CommonJS.** `resolve` steps through exports that only pass on another symbol. In
   projects with JavaScript, every mention of the name that resolves to the symbol is itself a use
   and a new starting point for the compiler's search. Export and import sides are renamed together;
   an unrelated `{ name }` object keeps its property name.
4. **Unknown stays unknown.** A use of the name on a value the compiler cannot type is never edited.
   Rename lists these places as a warning; delete is refused. HTML, Vue, Svelte and Astro files that
   mention the name are reported too.
5. **Checking.** JavaScript is always type-checked internally, so a change can be compared before and
   after. Type errors are shown to the user only in files that opted in (`checkJs`, `// @ts-check`);
   other files show syntax errors and a short list of definite mistakes.

## Consequences

- Projects without JavaScript use the same searches as before.
- Object namespaces (`const Utils = { … }`), code inside IIFEs, and `const api = { a };
  module.exports = api` are not followed. A rename keeps the exported name there, so callers still work.
- "No new errors" is weaker evidence in JavaScript than in TypeScript, which is why decision 4 exists.
