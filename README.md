# NAO board

A task board for a team: the plan, its phases, decisions, who is away, and notes on each task.
It was built for the NAO team, and handed to Simon to steward on 15 Dec 2026.

**Open it:** https://jayfcousins-cell.github.io/nao-board/ and sign in with a GitHub token. You need
access to the private data repo, `jayfcousins-cell/nao-board-data`.

## How it works

Everything runs on GitHub. No server, no Firebase, no Google.

- **The page** runs on GitHub Pages, from `public/nao/board/`. Every change a person makes is saved
  as a commit to the private data repo, so who can use the board is whoever has access there.
- **The worker** (`worker/run.js`) runs every half hour as a GitHub Action. It reads the team's
  notes repo (the action list, transcripts, every note), has AI read new calls, and checks
  connected Fathom and Fireflies recorders. It writes what it finds into the data repo.

More: [how it works](docs/ARCHITECTURE.md) · [the data files](docs/DATA.md) ·
[common changes](docs/HOW-TO.md) · [rules for Claude](CLAUDE.md)

## What is where

| Path | What |
|---|---|
| `public/nao/board/` | The page: `index.html`, `config.js`, `repo-mode.js` (talks to the data repo), `js/` (the board's code), `css/` |
| `worker/` | The half-hourly worker, its stand-in database, and `suggest.js` for Claude's suggestions |
| `functions/agents/` | The logic the worker runs, kept from the board's Firebase days. Not a server. |
| `test/` | Checks and a local preview, on made-up data |
| `docs/` | How it works, the data, common changes |

## Changing it

```sh
npm test            # every check, on made-up data, with no keys and no network
npm run preview     # the board on http://localhost:8765/, signed in as Simon
```

Work on a branch and open a pull request. The checks run on it automatically. A merge to `main`
goes live in about a minute.

## Start your own

1. Fork this repo. Make a **private** data repo, and copy `board.example.json` into it as `board.json`.
2. In your fork, change `public/nao/board/config.js`: `data`, `code`, and `people` (your team's
   GitHub names). The team's names are also written in a few other places: see
   [docs/HOW-TO.md](docs/HOW-TO.md).
3. Make a new lock key: `node -e "const k=require('crypto').generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'der'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});console.log(k.publicKey.toString('base64'));require('fs').writeFileSync('board.pem',k.privateKey)"`.
   Put the printed line in `config.js` as `lockKey`, then run `gh secret set BOARD_PRIVATE_KEY < board.pem` and delete `board.pem`.
4. Add the other secrets (`gh secret set NAME`; see [the keys](docs/ARCHITECTURE.md#the-keys)). Change
   the data repo and team repo names in `.github/workflows/worker.yml` and in
   `functions/agents/nao-board-store.js` (`REPO`).
5. Settings › Pages › Source: GitHub Actions. Your board goes live at `https://<you>.github.io/<fork name>/`.
6. Invite your team to the data repo.

## Licence

GNU Affero General Public License v3 (share-alike). You can fork it, change it and run it, as long
as what you share or run for others stays open under the same licence. See `LICENSE`.
