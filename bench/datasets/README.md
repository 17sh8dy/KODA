# Development datasets

| Directory | Purpose |
|---|---|
| `instructions/train` | Examples used to build and tune approaches. |
| `instructions/dev` | Examples used to compare approaches during development. |

**Held-out data is not here.** It lives outside the repository; see
[docs/heldout-dataset.md](../../docs/heldout-dataset.md).

Format: JSON Lines, one example per line — `{"id", "text", "intent", "tags?"}`. Intent labels are
defined in [`bench/runner/src/labels.ts`](../runner/src/labels.ts). Files are validated on load
(unknown fields, invalid labels and duplicate ids are errors).

The Phase 0 seed sets are small and were written by the assistant; Phase 1 expands them.
