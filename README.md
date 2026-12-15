# NAO board

A task board for a team: plan, phases, decisions, who is away, notes on each task. Built for the
NAO team, handed to Simon on 15 Dec 2026 to steward (trim it to the most useful things, try an inbox
view, Kanban and Gantt views).

**Open it:** https://jayfcousins-cell.github.io/nao-board/

## It needs nobody's server

The page runs on GitHub's free hosting, and the tasks sit in a plain file (`board.json`) in a
**separate private repo**. Each person signs in with their own GitHub token; the board reads that
file and saves every change back as a commit. So:

- Who can see and change the board is simply who has access to the data repo.
- The history of the data repo is the history of the board: who changed what, and when.
- No Canopy, no Weave sign-in, no Google, no keys belonging to anyone but the person using it.

This copy reads `jayfcousins-cell/nao-board-data` (private, for the NAO team).

## Start your own

1. Fork this repo.
2. Make a **private** repo for your data and put a copy of `board.example.json` in it, named `board.json`.
3. In your fork, change `public/nao/board/config.js`: `data` to your data repo, and `people` to
   your team's GitHub names and the names to show.
4. In your fork, Settings > Pages > Source: GitHub Actions. Your board goes live at
   `https://<you>.github.io/<fork name>/`.
5. Invite your team to the data repo. They open the board and sign in with a GitHub token.

## What is here

- `public/nao/board/`: the page (`index.html`, one file), its look (`agnesiv.css`), `config.js`,
  and `repo-mode.js`, which plays the part the server used to play, inside the browser.
- `functions/agents/`: the original server side, for anyone who wants to run the board on their
  own server instead (`mode: 'server'` in config.js). It needs a Firebase project.
- `test/`: a local preview (`node test/serve.js`, then open http://localhost:8765/nao/board/ and
  run `localStorage.setItem('nao_board_key','local-test-key')` once in the console) and checks.

Without a server there is no AI reading of calls and no Fathom or Fireflies connection: add those
as tasks by hand, or run the server side.

## Licence

GNU Affero General Public License v3 (share-alike): fork it, change it, run it, as long as what you
share or run for others stays open under the same licence. See `LICENSE`.
