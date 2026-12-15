# How the board works

Everything runs on GitHub. There is no server, and there must never be one (Jay's rule).

```
                 treedeerheart/NAO_Shared (the team's notes)
                   "0.5 Action Items.md", transcripts, every note
                                   │  read every half hour
                                   ▼
 Fathom / Fireflies ──────►  THE WORKER  ◄────── audio/ recordings (Groq writes them out)
 (keys people connected)   worker/run.js, a GitHub Action          OpenRouter reads each transcript
                                   │  writes
                                   ▼
               jayfcousins-cell/nao-board-data (private)
               repo.json · notes.json · server.locked    ← the worker's
               board.json                                 ← people's
                                   ▲  reads both, saves to board.json
                                   │  (each person's own GitHub token)
                     THE PAGE (GitHub Pages)
             https://jayfcousins-cell.github.io/nao-board/
```

## The three parts

| Part | Where | Runs | Writes |
|---|---|---|---|
| **The page** | `public/nao/board/` | In each person's browser | `board.json`, one commit per change |
| **The worker** | `worker/run.js` + `functions/agents/` | GitHub Actions, every 30 minutes, and at once on "Harvest it now" or when a recorder is connected | `repo.json`, `notes.json`, `server.locked` |
| **The data** | `jayfcousins-cell/nao-board-data` (private) | | |

Who can see and change the board is simply who has access to the data repo. Its commit history is
the board's history.

## Where new data comes from

| Input | Comes from | How it gets in | Lands in |
|---|---|---|---|
| Action list | `0.5 Action Items.md` in NAO_Shared | The worker reads every line like `- [ ] **Owner: task** detail`. `[x]` means done; a date comes from a `NAO_2026-12-01_…` session code; only names on the team list become owners. | `repo.json` → `repoTasks` |
| Transcripts | `.md` files in NAO_Shared whose path mentions transcript, fundraiser, treasury, member journey, daily check-in, on location or lunation 80, and whose front matter is not `harvest_status: harvested` or `done` | The worker makes a card for each, then OpenRouter reads up to six per run: summary, decisions, tasks (only ones a named person committed to), ideas, open questions | `repo.json` → `intake` |
| Recorded calls | Fathom or Fireflies, for whoever connected one on the board | The worker asks each recorder for new calls. Only NAO calls are kept (two or more team members invited, or a NAO word in the title). Duplicates are merged. A call can be held so only its owner sees it until they release it. | `repo.json` → `intake` |
| Audio | A recording dropped into the data repo's `audio/` folder (under 25 MB) | Groq writes it out, then it is read like any call | `repo.json` → `intake` |
| Note search, "Flagged for you" | Every `.md` in NAO_Shared; `flag_for:` in its front matter | The worker indexes them | `notes.json`, `repo.json` → `flags` |
| Typed on the board | People | The page saves each change | `board.json` |
| Claude suggestions | `node worker/suggest.js "task" "detail"` | Waits in Transcripts under "Suggested by Claude" until a person says it is a task | `board.json` |

Nothing goes on the board by itself: a transcript's tasks, or a Claude suggestion, wait in the
Transcripts tab until somebody keeps them.

## The worker, one run

`worker/run.js` runs the board's original server code (`functions/agents/`) unchanged, with
Firebase and Firestore swapped for stand-ins (`worker/store.js` keeps the data in
`server.locked`, encrypted). Each run:

1. picks up recorders people connected, and held calls they released (from `board.json`);
2. reads NAO_Shared: the action list, transcripts, every note;
3. has OpenRouter read up to six waiting transcripts (the one "Harvest it now" asked for first);
4. asks each connected Fathom or Fireflies for new calls;
5. writes out recordings in `audio/` with Groq;
6. writes `repo.json`, `notes.json` and `server.locked`, and commits them to the data repo.

A missing key switches its part off: no `OPENROUTER_KEY` means transcripts wait unread, no
`GROQ_KEY` means recordings wait.

## The page

- `index.html` is the layout and the list of what it loads.
- `config.js` says which repos to use and maps GitHub names to the names shown.
- `repo-mode.js` loads first. The page was built to talk to a server at `/api/nao-board`; this
  file answers those calls inside the browser by reading and writing the data repo with the
  person's GitHub token, applying each change by the same rules the server kept. It also draws
  the GitHub sign-in.
- `js/` holds the board's code in plain files, loaded in the order `index.html` lists them. No
  build step: they share one global scope, so a file can use anything an earlier file defined
  while the page loads, and anything at all once it has loaded.
- `css/board.css` is the board's look; `agnesiv.css` is the Agnesiv skin on top
  (`?skin=plain` turns it off).

Every push to `main` goes live in about a minute (`.github/workflows/pages.yml`).

## The keys

In this repo's **Settings › Secrets and variables › Actions**. GitHub uses them for the worker and
never shows them to anyone. This repo and its Action logs are public, so nothing may ever print a key.

| Secret | For |
|---|---|
| `NAO_GH_TOKEN` | Reading NAO_Shared, writing to the data repo |
| `OPENROUTER_KEY` | The AI that reads transcripts and calls (lent by Jay) |
| `GROQ_KEY` | Writing out dropped recordings (lent by Jay) |
| `BOARD_PRIVATE_KEY` | Opening recorder keys. People's keys are locked in their browser with the public half (`lockKey` in `config.js`) before they are saved. |

## Why the folders have these names

- **`public/nao/board/`** is the page. The path copies where the board lived on Jay's old
  website; it was kept so history and links stay simple.
- **`functions/agents/`** is the logic the worker runs. The name comes from its Firebase days.
  **It is not a server**, and nothing here runs as one.

## Checks

`npm test` runs everything on made-up data (`test/fixtures/`) with the network faked: the worker,
every change the page saves, the recorders, and the page itself in headless Chrome. The same
checks run on every pull request (`.github/workflows/test.yml`). `npm run preview` opens the
board on http://localhost:8765/ against a stand-in GitHub.
