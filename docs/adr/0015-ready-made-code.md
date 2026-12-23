# ADR 0015: Ready-made code

Status: accepted (2026-12-22)

## Context

Generated bodies are placeholders (ADR 0013) because KODA does not invent logic. Some code is so well
known that there is nothing to invent: a debounce function, or a Three.js scene.

## Decision

1. **Pieces are written by hand** in `packages/lang-ts/src/recipes.ts` and shipped with KODA. Nothing is
   composed from descriptions. A scene is assembled from blocks that were tested together.
2. **Requests must match as a whole** (`readRecipes`). "a clamp function" is a ready-made piece; "a
   function clamp(v: number)" or "a debounce that logs" is not, and goes the usual way.
3. **One template serves TypeScript and JavaScript.** Text between « and » exists only in TypeScript;
   in JavaScript the types become documentation. Quotes, semicolons and indentation follow the project.
4. **Existing objects come first.** Lights, controls and shapes are inserted below the scene, camera and
   renderer of the open file when it creates exactly one of each in the same block, using their names.
   Otherwise the piece is written as a function.
5. **KODA installs nothing.** When Three.js is missing, the preview says which command to run.

## Consequences

- Adding a piece means adding a template, its wording and a check that it runs.
- Three.js pieces need ES modules. Plain scripts that use a global `THREE` only get inline pieces that
  need no add-on.
- The Three.js pieces were checked against version 0.188 in a browser. Tests in this repository cover
  the text and the helpers, not rendering.
