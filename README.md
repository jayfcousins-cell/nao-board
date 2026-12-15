# NAO board

A task board for a team: plan, phases, decisions, who is away, notes on each task. Built for the
NAO team, handed to Simon on 15 Dec 2026 to steward (trim it to the most useful things, try an inbox
view, Kanban and Gantt views).

**Open it:** https://jayfcousins-cell.github.io/nao-board/

## Everything runs on GitHub

No Firebase, no Canopy, no Google. Two repos and GitHub's own scheduled jobs:

- **The page** runs on GitHub's free hosting (this repo, `public/nao/board/`).
- **The data** sits in a separate **private** repo, `jayfcousins-cell/nao-board-data`. Each person
  signs in with their own GitHub token; every change they make is saved there as a commit. Who can
  see and change the board is simply who has access to that repo, and its history is the board's history.
- **The worker** (`worker/run.js`, run by `.github/workflows/worker.yml`) is the board's old server,
  run by GitHub every half hour. It reads the team's repo (treedeerheart/NAO_Shared: "0.5 Action
  Items.md", transcripts, every note), reads new transcripts with AI, asks connected Fathom and
  Fireflies recorders for new calls, writes out recordings dropped into the data repo's `audio/`
  folder (Groq), and builds the note search and "Flagged for you". "Harvest it now" and connecting a
  recorder start it at once.

### The keys

The worker's keys sit in this repo's **Settings > Secrets and variables > Actions**. GitHub uses them
for the worker and never shows them to anyone, the repo's owner included:

| Secret | What for |
|---|---|
| `NAO_GH_TOKEN` | reading NAO_Shared and writing to the data repo |
| `OPENROUTER_KEY` | the AI that reads transcripts and calls |
| `GROQ_KEY` | writing out dropped recordings |
| `BOARD_PRIVATE_KEY` | opening recorder keys people paste on the board (they are locked in the browser with the matching public key in `config.js`) |

Jay lends his OpenRouter and Groq keys while Simon works on the board. To stop lending, delete the
secret there; to use your own, replace it there. A missing key just switches that part off.

### Recorders

On the board: Transcripts > connect your recorder, paste your Fathom or Fireflies key. It is locked
in your browser before it is saved, so only the worker can open it. No address to paste anywhere:
the worker asks your recorder every half hour.

### Claude suggestions

`GH_TOKEN=$(gh auth token) node worker/suggest.js "the task" "detail"` adds a task that waits in
Transcripts under "Suggested by Claude" until somebody on the team says it is a task.

## Start your own

1. Fork this repo, and make a **private** data repo with `board.example.json` copied in as `board.json`.
2. In your fork, change `public/nao/board/config.js`: `data`, `code`, and `people` (your team's GitHub names).
3. Make a new lock key: `node -e "const k=require('crypto').generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'der'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});console.log(k.publicKey.toString('base64'));require('fs').writeFileSync('board.pem',k.privateKey)"`.
   Put the printed line in `config.js` as `lockKey`, then `gh secret set BOARD_PRIVATE_KEY < board.pem` and delete `board.pem`.
4. Add the other secrets above (`gh secret set NAME`). Change the data repo and team repo names in `.github/workflows/worker.yml` and `functions/agents/nao-board-store.js` (`REPO`).
5. Settings > Pages > Source: GitHub Actions. Your board goes live at `https://<you>.github.io/<fork name>/`.
6. Invite your team to the data repo.

## What is here

- `public/nao/board/`: the page. `index.html` is the layout and the list of what it loads; `js/` the
  board's code in plain files, loaded in the order index.html lists them (no build step); `css/` its
  styles, with the Agnesiv skin in `agnesiv.css`; `config.js` and `repo-mode.js`, which plays the
  server's part inside the browser.
- `worker/`: the half-hourly worker, its stand-in database (`store.js`), and `suggest.js`.
- `functions/agents/`: the board's original server code. The worker runs it as it is.
- `test/`: checks and a local preview, all on made-up data (`test/fixtures/`), with no keys and no
  network. `npm test` runs them (they run on every pull request too); `npm run preview` opens the
  board on http://localhost:8765/ against a stand-in for GitHub, signed in as Simon.

## Licence

GNU Affero General Public License v3 (share-alike): fork it, change it, run it, as long as what you
share or run for others stays open under the same licence. See `LICENSE`.
