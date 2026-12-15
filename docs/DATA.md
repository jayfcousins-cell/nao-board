# The data repo

`jayfcousins-cell/nao-board-data`, private. Who has access to it is who can use the board.

| File | Written by | What it is |
|---|---|---|
| `board.json` | The page (people) | Everything people changed on the board. One commit per change. |
| `repo.json` | The worker | What the board reads from NAO_Shared and the recorders. **Never edit by hand.** |
| `notes.json` | The worker | The index for note search. **Never edit by hand.** |
| `server.locked` | The worker | The worker's memory (readings, calls, recorder state), encrypted. **Never edit by hand.** |
| `people.json` | People | Team email → name, so recorders keep only NAO calls |
| `audio/` | People | Drop a recording here (under 25 MB, e.g. `2026-12-20 Call name.m4a`) |
| `nao-data/` | People, rarely | Calls read by hand before 15 Dec, shared artifacts, cheat sheets (PDFs), team-time link |
| `export-2026-12-15-intake.json` | Once, 15 Dec | The old Firebase board's readings, taken over once so they were not paid for twice |

## `board.json`

```jsonc
{
  "tasks":     { "<id>": Task },
  "phases":    { "<id>": Phase },
  "decisions": { "<id>": Decision },
  "triage":    { "<id>": Verdict },
  "away":      { "<name>": Away },
  "tracks":    { "<id>": Category },
  "recorders": { "<id>": Recorder },
  "releases":  { "<call id>": { "by", "at" } }
}
```

Every record carries `by` (who last changed it) and `at` (the day). Nothing is ever removed:
a delete sets `deleted: true`, so it stays in the record.

### Task

A task typed on the board is stored whole. A task from the action list (`r` + 8 hex, e.g.
`r75b75b57`) lives in `repo.json`, and only the fields someone changed on the board are stored
here, on top of it. If its line leaves the action list, those edits are no longer shown.

| Field | Meaning |
|---|---|
| `t`, `m` | Title and detail |
| `owner`, `owners` | First owner, and all of them (names from the team list) |
| `track` | Category (board column): `story`, `fund`, `treasury`, `portal`, `governance`, `opening`, `ops`, or one people added in `tracks` |
| `kind` | `needed`, `blocking` (others are waiting on it), `gated` (a gate we cannot pass yet) |
| `start`, `end`, `date` | Days, `YYYY-MM-DD` |
| `est`, `estBy` | Size estimate in days (sand ≤ 1, pebble ≤ 7, rock > 7), and who gave it |
| `after` | Ids of tasks this one waits on |
| `done`, `checkedBy`, `checkedOn` | Finished, by whom, when |
| `pri`, `priBy`, `priOn` | Made a priority by hand |
| `triage`, `proposed` | Waiting in Transcripts for someone to keep it |
| `talk` | Notes on the task: `[{ by, on, text, n, edited? }]`. Only the writer can change or remove theirs. |
| `source` | `human` (typed), `repo` (action list), `transcript`, `claude` |
| `added`, `addedBy`, `createdAt` | Set once, when typed on the board |
| `chip` | The short label on the card |
| `url` | Where it came from |
| `deleted` | Soft-deleted |

### The others

| Record | Fields |
|---|---|
| Phase | `name`, `what`, `start`, `end`, `add` / `drop` (task ids moved in or out by hand). The five built-in phases are in `js/setup.js`; a record here overrides one, or adds one. |
| Decision | `q` (the question), `status` (`open`, `leaning`, `decided`, `dropped`), `note`, `who`, `area`, `addedBy` |
| Triage verdict | `verdict` (`keep`, `drop`, `evidence`), `note`. Keeping a transcript card puts a "Harvest the transcript" task on the board. |
| Away | `until`, `note`. Their late work shows as waiting, not late. |
| Category | `name`. Joins the seven built-in columns. |
| Recorder | `provider` (`fathom`, `fireflies`), `keyLocked` (encrypted in the browser; only the worker can open it), `hold`, `repoCopy`, `deleted` |

## `repo.json`

| Field | What |
|---|---|
| `repoTasks` | One task per action-list line (fields as above, plus `ownerRaw`: the names as written) |
| `intake` | The Transcripts lane: one card per unharvested transcript or recorded call, with its reading (`summary`, `decisions`, `tasks`, `ideas`, `open`, `agreements`, `categories`) once read |
| `recorders` | Connected recorders, with counts and the last error. No keys. |
| `held` | Held calls, as a line only: `id`, `by`, `date`, `provider`. Their words stay in `server.locked`. |
| `flags` | Notes flagged for someone: `{ t, p, for }` |
| `repo` | The NAO_Shared commit read, and any error |
| `read` | When the worker last found something new |

## `notes.json`

`{ notes: [{ t, p, f, s, k }], waiting, commit }`: title, path, folder, the first words (for
search), and initials and acronyms (so "GIN" finds a note that never spells it out). `waiting`
counts notes not indexed yet; the worker reads 120 more per run.
