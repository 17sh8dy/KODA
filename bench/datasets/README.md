# Development datasets

| Directory | Purpose | Size |
|---|---|---|
| `instructions/train` | Building the lexicon/signatures and tuning approaches | ~200 |
| `instructions/dev` | Comparing approaches and calibrating thresholds | ~100 |
| `instructions/extensibility` | Examples for the reserved `delete_symbol` operation (extensibility experiment only) | 15 |

**Held-out data is not here.** It lives outside the repository; see
[docs/heldout-dataset.md](../../docs/heldout-dataset.md) for the format (v2) and conventions.

All files are JSON Lines validated on load (unknown fields, invalid labels, duplicate ids and
malformed steps are errors). A consistency test checks that every gold target exists in its fixture
vocabulary (`bench/fixtures/vocabularies/`).

All examples here were written by the assistant, so they share its phrasing habits. Dev results
will be optimistic for that reason (and because development iterates on dev); the held-out set
written by the user is the honest measurement.
