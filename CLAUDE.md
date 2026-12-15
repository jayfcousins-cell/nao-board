# For Claude working on this repo

Read `README.md`, then `docs/ARCHITECTURE.md`. The data formats are in `docs/DATA.md`, and
everyday changes are in `docs/HOW-TO.md`.

## Rules (Jay, at handover, 15 Dec 2026)

- **Never add Firebase or any other server.** Everything runs on GitHub: Pages for the page,
  Actions for the worker, a private repo for the data.
- **`functions/agents/` is the original server code.** The worker runs it unchanged, with a
  stand-in database (`worker/store.js`). Keep it working when you change it. Despite the name,
  it is not a server.
- **`board.json` holds only what people changed on the board.** `repo.json`, `notes.json` and
  `server.locked` are written by the worker: never edit them by hand.
- **To suggest a task:** `GH_TOKEN=$(gh auth token) node worker/suggest.js "task" "detail"`. It
  waits in Transcripts until a person keeps it. Nothing goes on the board without a person
  saying so.
- **Never print or log a key.** This repo is public, and so are its Action logs.

## Working here

- `npm test` before every pull request. It runs everything on made-up data with the network
  faked, and the same checks run on every pull request. Never put real NAO text into
  `test/fixtures/`, because this repo is public.
- `npm run preview` serves the board on http://localhost:8765/ against a stand-in GitHub.
- Push to `main` goes live in about a minute. Work on a branch, and let the person merge.
- The page has no build step. `public/nao/board/js/*.js` are plain scripts sharing one global
  scope, loaded in the order `index.html` lists them. Code that runs while the page loads may
  only use what earlier files defined. Code in handlers and callbacks can use anything.
- `repo-mode.js` answers the page's `/api/nao-board` calls from the data repo. Its `apply()`
  keeps the same rules as `handle()` in `functions/agents/nao-board-store.js`. Change one, and
  check the other.
- Team names are written in five places (see `docs/HOW-TO.md`). Keep them in step.
