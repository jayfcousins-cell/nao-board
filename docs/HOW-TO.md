# Common changes

Each change: on a branch, `npm test`, open a pull request, merge. It is live about a minute later.

## Someone joins the team

1. Invite them to the data repo, `jayfcousins-cell/nao-board-data`. That is what lets them use the board.
2. The name is written in five places. Add it to each one that applies:

| Where | What it does |
|---|---|
| `public/nao/board/config.js` → `people` | Their GitHub name → the name shown. Without it they show by their GitHub name. |
| `public/nao/board/js/setup.js` → `PEOPLE` (and `CORE`, `GROUPS`) | Who can own a task, who "everyone" means, the groups in the Showing menu |
| `public/nao/board/js/insights.js` → `BOARD_PEOPLE` | Who a call's task can go to |
| `functions/agents/nao-board-store.js` → `PEOPLE` | Names the action-list reader and the AI reader accept as owners |
| `nao-board-data/people.json` | Their email, so their calls count as NAO calls |

## Phases

The five built-in phases (names and dates) are in `public/nao/board/js/setup.js`. On the board,
"add a phase" and editing a phase's dates save to `board.json`, which wins over the built-in ones.

## Categories (board columns)

The seven built-in ones are in `public/nao/board/js/setup.js`; "+ category" on the board adds
more. Which column an action-list line lands in is guessed from its words:
`TRACK_RULES` in `functions/agents/nao-board-store.js`.

## The AI that reads transcripts

The model is `anthropic/claude-sonnet-4.6` by default (`worker/run.js`), with fallbacks in
`functions/agents/nao-board-store.js` (`HARVEST_MODELS`). The instructions it gets are
`HARVEST_SYSTEM` in the same file.

## Keys

Settings › Secrets and variables › Actions in this repo. To use your own OpenRouter or Groq key
in place of Jay's, replace the secret there (`gh secret set OPENROUTER_KEY`). To switch a part off,
delete its secret.

## Run the worker now

Actions › Board worker › Run workflow, or `gh workflow run worker.yml`.

## Look at a change before it goes live

`npm run preview`, then http://localhost:8765/: the board with made-up data, signed in as Simon.
Nothing is sent anywhere.
