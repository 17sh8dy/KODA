# ADR 0016: Projects with several packages

Status: accepted (2026-12-22)

## Context

Many projects have a tsconfig.json per package and none, or an empty one, at the top. KODA analysed
those with default settings and reported thousands of errors that no package has.

## Decision

1. **One program for the whole folder**, so usages and renames cross package borders. A language
   service per package would be exact, but would split that view and analyse shared code repeatedly.
2. **Imports resolve per file**, with the settings of the package the file belongs to. Another
   package's build output is replaced by its source.
3. **Everything else is combined** (`config.ts`): libraries, type packages and declaration files are
   added up; permissions count when one package has them; style checks only when all agree. The largest
   package decides the rest, such as strictness.
4. **Files outside every package's settings** stay searchable and are checked before and after a
   change, but their errors are not reported as errors of the project.

This applies only when the top-level config lists no files.

## Consequences

- Error counts match the packages' own compiler runs in the projects tried, but a package that is
  stricter or looser than the largest one can differ from its own run.
- A package can see the globals of another one, so a browser name used in server code is not reported.
