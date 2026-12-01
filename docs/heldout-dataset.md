# Held-out instruction dataset

The held-out set measures how well Koda generalizes to instructions nobody tuned it on.
It is only useful if development never sees it.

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

## File format

One or more `*.jsonl` files. Each line is one example, in the same format as the development sets
(`bench/datasets/instructions/train`, `dev`):

```json
{"id": "ho-0001", "text": "creat a new clas for managing inventory", "intent": "create_class", "tags": ["misspelled"]}
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Unique across all files in the set |
| `text` | yes | The instruction exactly as a developer might type it (keep the typos) |
| `intent` | yes | The intended operation label (see `bench/datasets/instructions/LABELS.md`) |
| `tags` | no | Free-form labels such as `misspelled`, `informal`, `ambiguous` |

Gold fields will grow in Phase 1 (targets, slots). Write the instruction as naturally as possible;
the label is your judgement of what you meant.

## Running an evaluation (you)

```powershell
$env:KODA_HELDOUT_DIR = "C:\KodaHeldout"
npm run bench -- smoke --heldout
```

The output and the run record contain aggregate metrics plus a SHA-256 per held-out file, and the
run is appended to the ledger.
