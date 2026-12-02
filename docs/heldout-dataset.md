# Held-out instruction dataset

The held-out set measures how well Koda generalizes to instructions nobody tuned it on.
It is only useful if development never sees it.

## Before you write: one important rule

**Write your held-out examples before you try Koda's interpreter** (sidebar or `interpret` CLI).
Once you have seen what Koda understands, you will unconsciously phrase things its way. Write as
you would naturally type to a colleague — typos, shorthand and all.

Aim for **150+ examples** (more gives tighter confidence intervals). A natural mix helps:
simple and multi-step requests, misspelled and sloppy ones, ambiguous ones, requests that refer to
"this"/"it", and a few things Koda should refuse.

## Where it lives

**Outside this repository**, at a location you choose, for example `C:\KodaHeldout`.
The benchmark runner finds it only through:

- the `KODA_HELDOUT_DIR` environment variable, or
- the `--heldout-dir <path>` flag.

There is no default. The runner **refuses** a held-out directory that resolves inside the
repository (including via symlinks/junctions), and refuses to load held-out data at all unless
`--heldout` is passed.

## What the protections do — and do not do

| Protection | Protects | Does **not** protect |
|---|---|---|
| Aggregate-only output | Evaluation *results*: no per-example outcomes, failures or contents are printed or recorded | Direct reading of the dataset files |
| Location outside the repo | Accidental commits; casual browsing during development | A determined reader with file access |
| In-repo path guard + `.gitignore` | Misconfiguration that would put held-out data in the repo | — |
| Ledger (`bench/results/heldout-ledger.jsonl`) | Visibility: how often the held-out set was evaluated | — |

Real access separation comes from process, not code:

1. Claude (the development assistant) works inside `D:\Dev\KODA`. Reading files elsewhere raises a
   permission prompt that you can deny.
2. Optionally, add a Claude Code deny rule for the held-out path in your own settings
   (`permissions.deny`, e.g. `Read(C:/KodaHeldout/**)`). This is your setting to manage.
3. Working rule: **Claude never reads held-out files and never runs held-out evaluations unless you
   explicitly ask in that turn.** By default, you run them.

## File format (v2)

One or more `*.jsonl` files; one example per line. Only `id`, `text` and `intent` are required —
add the richer fields when you can.

```json
{"id": "ho-0001", "text": "creat a new clas for managing inventory", "intent": "create_class", "tags": ["misspelled"]}
{"id": "ho-0002", "text": "rename speed to moveSpeed", "intent": "rename_symbol", "context": {"vocabulary": "game"}, "steps": [{"operation": "rename_symbol", "slots": {"target": "Player.speed", "newName": "moveSpeed"}}]}
{"id": "ho-0003", "text": "explain this", "intent": "explain_code", "context": {"vocabulary": "game", "selection": "Pathfinder.findPath"}, "steps": [{"operation": "explain_code", "slots": {"target": "$selection"}}]}
{"id": "ho-0004", "text": "make a Quest class and give it a complete method", "intent": "create_class", "steps": [{"operation": "create_class", "slots": {"name": "Quest"}}, {"operation": "add_method", "slots": {"target": "$1.class", "name": "complete"}}]}
{"id": "ho-0005", "text": "fix update", "intent": "fix_error", "context": {"vocabulary": "game"}, "expect": "clarify", "tags": ["ambiguous"]}
{"id": "ho-0006", "text": "order me a pizza", "intent": "unsupported"}
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Unique across all files in the set |
| `text` | yes | The instruction exactly as a developer might type it (keep the typos) |
| `intent` | yes | The operation you meant (for multi-step: the first one). Labels: `bench/runner/src/labels.ts` |
| `tags` | no | Free-form, e.g. `misspelled`, `informal`, `ambiguous`, `multi-step` |
| `context.vocabulary` | no | A fixture project: `game`, `webapi` or `utils` (`bench/fixtures/vocabularies/`) |
| `context.selection` | no | Qualified name of the symbol under the cursor, e.g. `Player.heal` |
| `steps` | no | Gold steps: `operation` plus `slots` (see below) |
| `expect` | no | What Koda *should* do: `execute`, `preview`, `clarify`, `refuse`. Default: read → `execute`, write → `preview`, `unsupported` → `refuse`. Set `clarify` when the request is genuinely ambiguous. |

### Labels

`create_function`, `create_class`, `add_method`, `add_field`, `add_feature`, `find_usages`,
`find_definition`, `explain_code`, `explain_error`, `fix_error`, `rename_symbol`,
`optimize_performance`, `generate_tests`, `delete_symbol`, `unsupported`.

### Slot conventions

| Slot | Used by | Value |
|---|---|---|
| `target` | most operations | Qualified symbol from the vocabulary (`Player.speed`, `clamp`); `$selection` for "this"/"it"/"here"; `$file` for "this file"; `$1.class` for the output of step 1 |
| `name` | create/add operations | The new identifier, if you gave one |
| `newName` | `rename_symbol` | The new name |
| `purpose` | create/feature operations | Free text; only its presence is scored |

Without `context.vocabulary`, write `target` as you named it (e.g. `saveGame`).

Editor context: if an example has **no `context` at all**, the benchmark assumes the editor has
something selected (so "this"/"it" can be satisfied). If it has a `context` object, only what it
states exists — "explain it" with a context but no `selection` should expect `clarify`.

## Running an evaluation (you)

The Phase 1 evaluation must test the **frozen Phase 1 code** (git tag `phase-1-frozen`), even while
later phases are developed. This command checks the tag out into `.worktrees/` (gitignored),
builds it, and evaluates your held-out set with it:

```powershell
$env:KODA_HELDOUT_DIR = "C:\KodaHeldout"
npm run heldout:phase1
```

The output and the run records contain aggregate metrics plus a SHA-256 per held-out file, and
each run is appended to the ledger (`bench/results/heldout-ledger.jsonl`). The calibration grid is
not run on held-out data. If a file has a formatting problem, the run stops before evaluating
anything and reports the file and line (never the text).
