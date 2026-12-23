# ADR 0013 — Creating code without a model

- Status: Accepted (2026-12-22)

## Context

Phase 4 lets KODA write code. Without a model it cannot know what a function should do, but much of
what surrounds the logic is determined by the request, the project and its types.

## Decision

1. **Operations:** `create_class`, `create_interface`, `create_enum`, `create_function`, `add_method`,
   `add_field` and `generate_tests`. Constructors, type aliases and known recipes come later.
2. **Exact code is read before the interpreter.** `prepareRequest` (core) takes parameters, types,
   values, `extends`/`implements` and the file out of the sentence, and gives the interpreter plain
   words ("a method called reload to Player"). The interpreter only gained two operations, as data.
3. **The compiler completes the outline.** Missing members and imports come from TypeScript's own
   code fixes, run in memory. If a name can be imported from several places, KODA leaves it and the
   preview shows the error.
4. **Bodies are placeholders** that throw, and the preview says so. KODA never guesses logic. When a
   needed detail is missing (a name, a field's type, the file for a function) it asks for it.
5. **Project style** decides indentation, quotes, semicolons, line endings, file names, import
   endings and ES or CommonJS exports. In JavaScript, types become JSDoc.
6. **Writing.** Creating never overwrites a file and never leaves the workspace folder. Files are
   deleted only to undo their creation, and only if they are unchanged on disk.

7. **Several creations in one request** are split into complete requests (`prepareRequests`). Each is
   planned on the project as the previous ones left it, in memory, then all are combined into one
   changeset with one check, one approval and one undo. If one step fails or is unclear, nothing is
   proposed. Renames and deletes are not combined.
8. **Test outlines** go where the project keeps its tests. Cases come from the code only: the result,
   optional parameters, empty results and thrown messages. Each is a to-do, never a fake check.

## Consequences

- Generated code goes through the same preview, before/after compiler check and approval as a rename.
- "implicitly has an 'any' type" is not reported as a new error in JavaScript that did not opt into
  type checking.
