# ADR 0017: The user's own snippets

Status: accepted (2026-12-22)

## Context

Ready-made code (ADR 0015) covers only what ships with KODA, and grows the download with every piece.
What people want to reuse is mostly their own code.

## Decision

1. **A snippet is code the user saved**, from the selection or a whole declaration. It must be complete:
   declarations, class members, or statements. That decides where it goes when added.
2. **Package imports are remembered, project code is not.** Names the snippet needs from its project are
   listed when saving.
3. **"add enemy" is a snippet request only if a snippet of that name exists**, or the word "snippet" is
   used. Names that start like other requests ("method ...") are refused.
4. **Adding is an ordinary change**: preview, compiler check, Apply, Undo. "called X" renames the first
   declaration by symbol, not by text.
5. **Storage is one JSON file in the extension's global storage**, read on every request and written to a
   temporary file first. A damaged file is reported and left alone. The worker never touches it; the
   extension passes the snippets in and stores the result.

## Consequences

- Saving and deleting take effect at once, without a preview: they don't change the project.
- Snippets are not synced between computers.
