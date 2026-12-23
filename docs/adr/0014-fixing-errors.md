# ADR 0014: Fixing compiler errors

Status: accepted (2026-12-22)

## Context

Phase 5 starts with compiler-guided repair. TypeScript offers code fixes, but many of them only
silence an error (`any`, `@ts-ignore`) or guess, and it does not say which are worth taking.

## Decision

1. **Which error** is read from the request by `readFix` before the interpreter runs: the cursor, a
   named line, a file, the project, or a declaration. If the place is unclear, KODA asks; it never
   picks an error for the user.
2. **Candidates** are the compiler's code fixes on an allowlist, plus `await` for a promise used as
   its value. Fixes that add `any`, create files, run commands, change settings or edit files outside
   the project are not on it.
3. **Every candidate is applied in memory.** It is offered only when its error is gone and no other
   error appears in the files it changes. Imports and inherited members may bring other errors to
   light; those are shown in the preview.
4. **Several candidates** become a question. Each answer is an ordinary request that names the place
   and the fix, so it still works when the cursor has moved.
5. **Many errors at once** use only fixes with one obvious meaning, one after the other, each seeing
   the project as the previous ones left it. The result is one change with one undo. The rest is
   listed for the user.
6. **No safe fix** is a normal answer, with the compiler's message and what usually helps.

## Consequences

- KODA fixes what the compiler can see. Logic errors are out of scope.
- JavaScript without type checking reports few errors. Unknown names are looked at only when the
  user points at one or asks for missing imports, because they may be globals.
- Spelling fixes are the compiler's closest match, so the preview asks the user to check them.
