// nao-board-store.js - the shared state behind the NAOMS Process Dashboard (/nao/board/).
//
// A fork of board-store.js (the Weave Process Management Dashboard), with three differences
// that matter:
//
//   1. Reading is closed. The Weave board's page carried its tasks and the function only
//      held edits. Here the page carries no task text at all, and GET answers only a
//      signed-in person on nao-allowlist.json (or Jay's GARDEN_ADMIN_KEY).
//   2. The tasks come from the team's own repo, treedeerheart/NAO_Shared (branch main),
//      read with the GitHub REST API using the NAO_GH_TOKEN secret:
//        - every line of "0.5 Action Items.md" that reads  - [ ] **Owner: task** detail (NAO_...)
//        - every transcript note whose harvest status is not harvested or done, which
//          becomes a card in the "Transcripts to harvest" lane. No model reads anything.
//      The read is cached in memory for ten minutes.
//   3. Its own Firestore collections (nao_board_*). Nothing here touches weave_*.
//
//   GET  /api/nao-board                              -> { tasks, phases, triage, intake, repo, actor }
//   POST { action:'task',   id, fields:{…} }         -> patch one task (a repo task's edits win over the repo)
//   POST { action:'add',    task:{…} }               -> a task somebody typed or spoke
//   POST { action:'delete', id }                     -> soft delete, kept for the record
//   POST { action:'phase',  id, fields:{…} }         -> a phase's name, dates, membership
//   POST { action:'triage', id, verdict, note }      -> keep | drop | evidence | clear
//   POST { action:'decision', id, fields:{…} }       -> a question to settle and where it stands
//   POST { action:'away', id:name, fields:{until} }  -> someone away, so their work is not late
//
// Every write is stamped with who made it and when.
const { onRequest }    = require('firebase-functions/v2/https');
const { onSchedule }   = require('firebase-functions/v2/scheduler');
const { defineSecret } = require('firebase-functions/params');
const admin            = require('firebase-admin');
const crypto           = require('crypto');

if (!admin.apps.length) admin.initializeApp();

const GARDEN_ADMIN_KEY = defineSecret('GARDEN_ADMIN_KEY');
const NAO_GH_TOKEN     = defineSecret('NAO_GH_TOKEN');
const OPENROUTER_KEY   = defineSecret('OPENROUTER_KEY');

const PEOPLE_BY_EMAIL = (() => {
  const raw = require('./nao-allowlist.json').people || {};
  const out = {};
  for (const k of Object.keys(raw)) out[k.trim().toLowerCase()] = String(raw[k]);
  return out;
})();

const TASKS  = 'nao_board_tasks';
const PHASES = 'nao_board_phases';
const TRIAGE = 'nao_board_triage';
const DECIDE = 'nao_board_decisions';
const AWAY   = 'nao_board_away';
const HARVESTS = 'nao_board_harvests';
const TRACKS_C = 'nao_board_tracks';     // task categories (board columns) people added   // one reading per transcript, written by the harvester

const REPO        = 'treedeerheart/NAO_Shared';
const BRANCH      = 'main';
const ACTION_FILE = '0.5 Action Items.md';
const CACHE_MS    = 10 * 60 * 1000;

const PEOPLE = ['Jay', 'Ruben', 'Alex', 'Tree', 'Simon', 'Andrew', 'Day', 'Viktoria', 'Jonathan', 'Paul', 'Nesma', 'Claude', 'Team'];
const DSTATUS = ['open', 'leaning', 'decided', 'dropped'];

const clip   = (s, n) => String(s == null ? '' : s).replace(/\r?\n+/g, ' ').trim().slice(0, n);
/* A calendar day this board could mean. A half-typed year (0002) is not one. */
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && +String(s).slice(0, 4) >= 2000 && +String(s).slice(0, 4) <= 2100;
const hash8  = s => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 8);

/* ----------------------------------------------------------------------------- who */

async function resolveActor(req, bodyKey) {
  const KEY = process.env.GARDEN_ADMIN_KEY || '';
  const k = bodyKey || (req.query && req.query.key);
  if (KEY && k && String(k) === KEY) return { email: process.env.NAO_ADMIN_EMAIL || '', label: 'Jay', viaKey: true };
  const auth = String((req.headers && req.headers.authorization) || '');
  const w = auth.match(/^Weave (.+)$/);
  if (w) return weaveActor(w[1]);
  const m = auth.match(/^Bearer (.+)$/);
  if (!m) return null;
  try {
    const dec = await admin.auth().verifyIdToken(m[1]);
    const email = String(dec.email || '').toLowerCase();
    // By verified email only, whichever Firebase sign-in method produced the token.
    if (!email || dec.email_verified !== true) return null;
    const label = PEOPLE_BY_EMAIL[email];
    return label ? { email, label } : null;
  } catch (e) {
    return null;   // not a Firebase token
  }
}

/* A Weave sign-in counts when it holds a live membership of the NAO team community. The Weave
 * service decides that; we only ask it, and remember the answer for a minute. */
const WEAVE_COMMUNITY = 'nao-team';
const WEAVE_SESSION = 'https://canopy-website-ef7a8.web.app/api/weave-trust/session';
const weaveSeen = new Map();

async function weaveActor(token) {
  const hit = weaveSeen.get(token);
  if (hit && hit.until > Date.now()) return hit.actor;
  try {
    const r = await fetch(WEAVE_SESSION, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, requireCommunity: WEAVE_COMMUNITY }) });
    const v = await r.json();
    if (!v || v.ok !== true) return null;
    const bare = String(v.agentName || '').split('/@').pop();
    const label = PEOPLE.find(p => p.toLowerCase() === bare.toLowerCase()) || (bare.charAt(0).toUpperCase() + bare.slice(1));
    const actor = { email: '', weave: v.agentName, label };
    weaveSeen.set(token, { actor, until: Date.now() + 60 * 1000 });
    return actor;
  } catch (e) {
    return null;
  }
}

/* ------------------------------------------------------------------ the repo parser */

const CODE_RE = /NAO_(\d{4}-\d{2}-\d{2})_[A-Za-z]+_\d+/g;

function flattenLinks(s) {
  return String(s || '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/`([^`]*)`/g, '$1');
}

function stripCodes(s) {
  return String(s || '')
    // (NAO_x), (NAO_x, done NAO_y), (NAO_x; updated NAO_y), (done NAO_y)
    .replace(/\((?:\s*(?:done|updated)?\s*NAO_\d{4}-\d{2}-\d{2}_[A-Za-z]+_\d+\s*[;,]?\s*)+\)/g, '')
    .replace(CODE_RE, '')
    .replace(/\(\s*[;,]?\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// Keyword order matters: the first column that matches wins.
const TRACK_RULES = [
  ['story',      /storytell|video|brief|nesma|naming/i],
  ['fund',       /fundrais|investor|jonathan|\$/i],
  ['treasury',   /patronage|treasury|matching|payout|escrow|budget/i],
  ['portal',     /portal|leaderboard|backers|\bbuild/i],
  ['governance', /council|\bvow|conduct|principles|conflict|check-in/i],
  ['opening',    /mariposa|invitation|nov 24|nov 21|chrysalis/i],
];
function classifyTrack(title, detail) {
  for (const text of [title, detail]) {
    for (const [id, re] of TRACK_RULES) if (re.test(String(text || ''))) return id;
  }
  return 'ops';
}

const OWNER_RE = /^(Fundraising team|[A-Z][\w'’-]*(?:\s*\+\s*[A-Z][\w'’-]*)*)\s*(\([^)]*\))?\s*:\s*(.+)$/;

function parseOwner(bold) {
  const b = String(bold).trim().replace(/[:.]\s*$/, '').trim();
  const m = b.match(OWNER_RE);
  if (!m) return { raw: '', names: [], title: b, aside: '' };
  const raw = m[1].trim();
  const names = /^(fundraising team|team)$/i.test(raw) ? ['Team']
    : raw.split('+').map(x => x.trim()).filter(Boolean);
  return { raw, names, title: m[3].trim(), aside: (m[2] || '').replace(/[()]/g, '').trim() };
}

const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;

function blobUrl(path) {
  return 'https://github.com/' + REPO + '/blob/' + BRANCH + '/' +
    String(path).split('/').map(encodeURIComponent).join('/');
}

/* "0.5 Action Items.md" -> board tasks. One task per checkbox line with a bold lead. */
function parseActionItems(md, path) {
  const out = [];
  const seen = {};
  const url = blobUrl(path || ACTION_FILE);
  for (const line of String(md || '').split(/\r?\n/)) {
    const m = line.match(/^\s*[-*] \[( |x|X)\] \*\*(.+?)\*\*(.*)$/);
    if (!m) continue;
    const done = m[1].toLowerCase() === 'x';
    const boldRaw = m[2];
    const rest = m[3] || '';
    const codes = [...line.matchAll(CODE_RE)].map(x => x[1]);
    const date = codes.length ? codes[codes.length - 1] : '';
    const own = parseOwner(flattenLinks(boldRaw));
    let detail = stripCodes(flattenLinks(rest)).replace(/^[\s:–-]+/, '').trim();
    if (own.aside) detail = (cap(own.aside) + '. ' + detail).trim();
    const owners = own.names.filter(n => PEOPLE.includes(n));
    const unknown = own.names.filter(n => !PEOPLE.includes(n));
    if (unknown.length) detail = ('Named in the action list: ' + unknown.join(', ') + '. ' + detail).trim();
    let id = 'r' + hash8(boldRaw);
    seen[id] = (seen[id] || 0) + 1;
    if (seen[id] > 1) id = id + '-' + seen[id];
    const title = cap(own.title.replace(/\s*\.$/, ''));
    out.push({
      id, t: clip(title, 300), m: clip(detail, 4000),
      owner: owners[0] || 'unassigned', owners, ownerRaw: own.raw,
      track: classifyTrack(title, detail),
      kind: 'needed', chip: 'action list', source: 'repo',
      done, date, start: date, end: '',
      notes: [], tools: [], url,
    });
  }
  return out;
}

/* A small reader for the YAML front matter these notes use: scalars, quoted scalars,
   inline [a, b] lists and indented "- item" lists. Enough for date, participants and status. */
function parseFrontmatter(md) {
  const s = String(md || '');
  if (!s.startsWith('---')) return {};
  const end = s.indexOf('\n---', 3);
  if (end < 0) return {};
  const fm = {};
  let key = null;
  for (const raw of s.slice(3, end).split(/\r?\n/)) {
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    const item = raw.match(/^\s+-\s+(.*)$/);
    if (item && key) {
      if (!Array.isArray(fm[key])) fm[key] = [];
      fm[key].push(unq(item[1]));
      continue;
    }
    const kv = raw.match(/^([A-Za-z0-9_ -]+?)\s*:\s*(.*)$/);
    if (!kv) { key = null; continue; }
    key = kv[1].trim().toLowerCase().replace(/[\s-]+/g, '_');
    const v = kv[2].trim();
    if (v === '' || v === '>-' || v === '|') fm[key] = v ? '' : [];
    else if (/^\[.*\]$/.test(v)) fm[key] = v.slice(1, -1).split(',').map(unq).filter(Boolean);
    else fm[key] = unq(v);
  }
  return fm;
}
function unq(v) { return String(v).trim().replace(/^['"]|['"]$/g, ''); }

const TRANSCRIPT_DIRS = /transcript|on location|lunation 80|member journey|treasury|fundraiser|daily check-in/i;
function isTranscriptCandidate(path) {
  return /\.md$/i.test(path) && TRANSCRIPT_DIRS.test(path) && !/(^|\/)\./.test(path);
}
/* Given a candidate's path and front matter: is it a transcript, and is it unharvested? */
function triageCard(path, fm) {
  const type = String(fm.type || '').toLowerCase();
  const isTranscript = /transcript/.test(type) || (!type && /transcript|on location/i.test(path));
  if (!isTranscript) return null;
  const status = String(fm.harvest_status || '').toLowerCase().trim();
  if (status === 'harvested' || status === 'done') return null;
  const base = path.split('/').pop().replace(/\.md$/i, '');
  const date = isDate(fm.date) ? fm.date : ((base.match(/^(\d{4}-\d{2}-\d{2})/) || [])[1] || '');
  const parts = Array.isArray(fm.participants) ? fm.participants
    : (fm.participants ? String(fm.participants).split(',').map(x => x.trim()).filter(Boolean) : []);
  // The date is said once, in the brackets, rather than leading the title as well.
  const title = clip(fm.title || base.replace(/^\d{4}-\d{2}-\d{2}\s*[-–—]?\s*/, '') || base, 200);
  const bits = [date, parts.join(', ')].filter(Boolean).join(', ');
  return {
    id: 'h' + hash8(path),
    t: clip('Not harvested yet: ' + title + (bits ? ' (' + bits + ')' : ''), 300),
    title, date, participants: parts.slice(0, 12), path,
    folder: path.split('/').slice(0, -1).join(' / '),
    status: status || 'none', url: blobUrl(path),
  };
}
function sortCards(cards) {
  return cards.sort((a, b) => (b.date || '0000').localeCompare(a.date || '0000') || a.path.localeCompare(b.path));
}

/* ----------------------------------------------------------------- the GitHub read */

let CACHE = null;          // { at, data }
let INFLIGHT = null;
const FM_BY_SHA = new Map();   // blob sha -> front matter (blobs never change, so no expiry)
let ACTION_BY_SHA = { sha: '', tasks: [] };

async function gh(path, raw) {
  const token = process.env.NAO_GH_TOKEN || '';
  if (!token) throw new Error('the repo token is not set');
  const r = await fetch('https://api.github.com/repos/' + REPO + path, {
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'User-Agent': 'nao-board-store',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  // Never include the token, or the response headers, in what is thrown or logged.
  if (!r.ok) throw new Error('GitHub answered ' + r.status + ' for ' + path.split('?')[0].split('/').slice(0, 3).join('/'));
  return raw ? r.text() : r.json();
}

/* Write one new file into the repo (a recorded call). Never overwrites: an existing path fails. */
async function ghPut(path, text, message) {
  const token = process.env.NAO_GH_TOKEN || '';
  if (!token) throw new Error('the repo token is not set');
  const r = await fetch('https://api.github.com/repos/' + REPO + '/contents/' + path.split('/').map(encodeURIComponent).join('/'), {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'nao-board-store',
      'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, branch: BRANCH, content: Buffer.from(text, 'utf8').toString('base64') }),
  });
  if (!r.ok) throw new Error('GitHub answered ' + r.status + ' when writing a call');
}

async function inBatches(items, n, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += n) {
    out.push(...await Promise.all(items.slice(i, i + n).map(fn)));
  }
  return out;
}

async function readRepo() {
  const tree = await gh('/git/trees/' + BRANCH + '?recursive=1');
  const blobs = (tree.tree || []).filter(x => x.type === 'blob');
  const action = blobs.find(x => x.path === ACTION_FILE);
  let tasks = [];
  if (action) {
    if (ACTION_BY_SHA.sha !== action.sha) {
      ACTION_BY_SHA = { sha: action.sha, tasks: parseActionItems(await gh('/git/blobs/' + action.sha, true), action.path) };
    }
    tasks = ACTION_BY_SHA.tasks;
  }
  const cands = blobs.filter(x => isTranscriptCandidate(x.path));
  await inBatches(cands.filter(x => !FM_BY_SHA.has(x.sha)), 6, async (b) => {
    try { FM_BY_SHA.set(b.sha, parseFrontmatter(await gh('/git/blobs/' + b.sha, true))); }
    catch (e) { /* one unreadable note does not sink the board; it is tried again next time */ }
  });
  const intake = sortCards(cands.map(b => {
    const c = FM_BY_SHA.has(b.sha) ? triageCard(b.path, FM_BY_SHA.get(b.sha)) : null;
    if (c) c.sha = b.sha;
    return c;
  }).filter(Boolean));
  /* Every note in the repo, for search, attach and "Flagged for you". A failure here never
     sinks the board: it just has no notes to search this time. */
  let ni = { notes: [], flags: [], waiting: 0 };
  try { ni = await NOTE.build(blobs, CALLS_HELD()); }
  catch (e) { console.error('note index failed', String((e && e.message) || e)); }
  return {
    tasks, intake, notes: ni.notes, flags: ni.flags, notesWaiting: ni.waiting,
    commit: tree.sha || '', read: new Date().toISOString(),
    truncated: !!tree.truncated, err: action ? '' : 'no "' + ACTION_FILE + '" in the repo',
  };
}

/* Ten minutes, then read again. A failed read keeps the last good copy and says so. */
async function repoSnapshot(force) {
  if (!force && CACHE && Date.now() - CACHE.at < CACHE_MS) return CACHE.data;
  if (INFLIGHT) return INFLIGHT;
  INFLIGHT = readRepo()
    .then(data => { CACHE = { at: Date.now(), data }; return data; })
    .catch(e => {
      const msg = String((e && e.message) || 'could not read the repo');
      if (CACHE) { CACHE = { at: Date.now() - CACHE_MS + 60000, data: { ...CACHE.data, err: msg } }; return CACHE.data; }
      return { tasks: [], intake: [], commit: '', read: '', err: msg, failed: true };
    })
    .finally(() => { INFLIGHT = null; });
  return INFLIGHT;
}

/* ------------------------------------------------------------------- harvested calls */

/* Every call in nao-data has already been read, so its triage card arrives with the reading
   done: a summary and the tasks that came out of it. Nothing goes on the board by itself;
   people put the tasks they think matter there, one by one. The private call in `held` is
   skipped. Card ids match the repo lane's ('h' + hash of the path), so earlier verdicts hold. */
let CALLS = null;
function harvestedCalls() {
  if (CALLS) return CALLS;
  let d = null;
  try { d = require('./nao-data/transcripts.json'); } catch (e) { d = null; }
  const held = new Set((d && d.held) || []);
  const files = new Set(), cards = [], heldFiles = new Set();
  for (const t of ((d && d.transcripts) || [])) if (held.has(t.id) && t.file) heldFiles.add(t.file);
  for (const t of ((d && d.transcripts) || []).filter(x => !held.has(x.id))) {
    if (t.file) files.add(t.file);
    if (t.harvestFile) files.add(t.harvestFile);
    cards.push(callCard(t, t.file || ''));
  }
  CALLS = { files, cards, heldFiles };
  return CALLS;
}
/* One read call as a triage card: the same shape whether it was read by hand into nao-data or
   by the harvester below. Task ids come from the call and the words, so they hold across reads. */
function callCard(t, path) {
  const seen = {};
  const tasks = (t.tasks || []).filter(x => x.task).map(x => {
    let id = 'call-' + (t.id + '-' + x.task).replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 56);
    seen[id] = (seen[id] || 0) + 1;
    if (seen[id] > 1) id = id + '-' + seen[id];
    const owners = PEOPLE.filter(p => new RegExp('\\b' + p + '\\b', 'i').test(x.owner || ''));
    return {
      id, t: clip(x.task.replace(/\s*\.$/, ''), 300), who: x.owner || '', owner: owners[0] || 'Team',
      owners: owners.length ? owners : ['Team'], end: isDate(x.due) ? x.due : '', onList: !!x.alreadyInActionList,
      size: x.size || '', blockers: x.blockers || '', waitingOn: x.waitingOn || '',
      m: clip('From the call "' + t.title + '"' + (t.date ? ' on ' + t.date : '') + '.' +
        (x.size ? ' Size: ' + x.size + '.' : '') + (x.blockers ? ' Needs first: ' + x.blockers : ''), 4000),
    };
  });
  return {
    id: 'h' + hash8(path || t.id), t: t.title, title: t.title, date: t.date || '',
    participants: (t.people || []).slice(0, 12), path,
    folder: path.split('/').slice(0, -1).join(' / '), status: 'read',
    url: path ? blobUrl(path) : '', categories: t.categories || [],
    summary: t.summary || '', decisions: t.decisions || [], open: t.openQuestions || [], tasks,
    agreements: t.agreements || [], ideas: t.ideas || [],
    harvested: t.harvestedAt ? { at: t.harvestedAt, by: t.harvestedBy || 'the harvester' } : undefined,
  };
}

/* --------------------------------------------------------------------- the harvester */

/* A new transcript in the repo is read by a model as soon as the harvester sees it (every
   half hour, or at once when somebody presses "Harvest it now"), so its card arrives with the
   reading done, the same as the calls read by hand. Nothing goes on the board by itself and
   nothing is written back to the repo: the reading is kept in Firestore, keyed by the card,
   and redone only when the note itself changes. Held (private) calls are never sent. */
const HARVEST_MODELS = [require('./openrouter-config').MODELS['nao-harvest'], 'anthropic/claude-sonnet-4.5', 'google/gemini-2.5-pro'];
const HARVEST_SYSTEM =
  'You read the transcript or notes of a call of the NAO team (NAOMS, a regenerative game and ' +
  'community with seasons called Genesis, Chrysalis and Mariposa) and harvest it for the team board. ' +
  'Write plain, warm English, no jargon and no em dashes. Only report what the call actually says; ' +
  'never invent tasks, owners, dates or decisions. The team runs a facilitation protocol (Tree, 8 Dec 2026): ' +
  'a task exists only when a named person committed to it (said they will do it, or was asked and said yes). ' +
  'Something floated, wished for or suggested with no one taking it on is an idea, never a task. ' +
  'Answer with ONE JSON object and nothing else: ' +
  '{"title": a short title for the call, "summary": several sentences on what the call was about and ' +
  'what moved, "keyPoints": [short strings], "decisions": [what was agreed, one string each], ' +
  '"agreements": [how the team agreed to work or relate, one string each, not tasks], ' +
  '"ideas": [things floated but not taken on by anyone, one short string each], ' +
  '"openQuestions": [what was left open], "categories": [from Fundraising, Storytelling, Treasury, ' +
  'Portal, Governance, Community, Operations, Legal], "tasks": [{"task": one concrete action a named person ' +
  'committed to, starting with a verb, "owner": the person or people named, using only ' +
  'these names: ' + PEOPLE.join(', ') + ' (Team only when everyone committed together), "due": a date ' +
  'as YYYY-MM-DD only when one was said, else "", "size": "sand", "pebble" or "rock" only when a size was said, else "", ' +
  '"blockers": what they said they need first or depend on, else "", "waitingOn": the person they are waiting on, else ""}]}. ' +
  'Give every real commitment, however many there are, and leave the ideas in "ideas".';

function looseJson(text) {
  const s = String(text || ''), a = s.indexOf('{'), z = s.lastIndexOf('}');
  if (a < 0 || z <= a) return null;
  try { return JSON.parse(s.slice(a, z + 1)); } catch (e) { return null; }
}

async function harvestCard(db, card, by) {
  const text = card.text != null ? card.text : await gh('/git/blobs/' + card.sha, true);
  const user = 'File: ' + card.path + '\nDate: ' + (card.date || 'unknown') +
    '\nParticipants: ' + ((card.participants || []).join(', ') || 'not listed') + '\n\n' +
    String(text).slice(0, 300000);
  const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + OPENROUTER_KEY.value(), 'Content-Type': 'application/json',
      'HTTP-Referer': 'https://canopy-website-ef7a8.web.app/nao/board/', 'X-Title': 'NAO board harvester' },
    body: JSON.stringify({ model: HARVEST_MODELS[0], models: HARVEST_MODELS, route: 'fallback', max_tokens: 8000,
      messages: [{ role: 'system', content: HARVEST_SYSTEM }, { role: 'user', content: user }] }),
  });
  if (!r.ok) throw new Error('the model answered ' + r.status);
  const data = await r.json();
  const o = looseJson(data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content);
  if (!o || typeof o.summary !== 'string') throw new Error('the model answer could not be read');
  const list = (v, n) => (Array.isArray(v) ? v : []).map(x => clip(x, n)).filter(Boolean).slice(0, 60);
  const doc = {
    sha: card.sha, path: card.path, date: card.date || '', people: card.participants || [],
    title: clip(card.title || o.title, 200), summary: clip(o.summary, 4000),
    keyPoints: list(o.keyPoints, 500), decisions: list(o.decisions, 600), openQuestions: list(o.openQuestions, 600),
    agreements: list(o.agreements, 600), ideas: list(o.ideas, 300),
    categories: list(o.categories, 40).slice(0, 8),
    tasks: (Array.isArray(o.tasks) ? o.tasks : []).filter(x => x && x.task).slice(0, 80)
      .map(x => ({ task: clip(x.task, 300), owner: clip(x.owner, 120), due: isDate(x.due) ? x.due : '',
        size: /^(sand|pebble|rock)$/i.test(String(x.size || '')) ? String(x.size).toLowerCase() : '',
        blockers: clip(x.blockers, 300), waitingOn: clip(x.waitingOn, 120) })),
    model: data.model || HARVEST_MODELS[0], harvestedBy: by, harvestedAt: new Date().toISOString().slice(0, 10),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  await db.collection(HARVESTS).doc(card.id).set(doc);
  return doc;
}

/* The repo's unharvested notes that still want a reading (new, or changed since the last one). */
async function waitingCards(db, force) {
  const repo = await repoSnapshot(force);
  const calls = harvestedCalls();
  const cards = (repo.intake || []).filter(c => c.sha && !calls.files.has(c.path) && !calls.heldFiles.has(c.path));
  const snaps = await Promise.all(cards.map(c => db.collection(HARVESTS).doc(c.id).get()));
  return cards.filter((c, i) => !snaps[i].exists || snaps[i].data().sha !== c.sha);
}

/* Turn the repo lane's cards into read cards wherever a reading exists. */
function withHarvests(cards, hv) {
  return cards.map(c => {
    const h = hv[c.id];
    if (!h) return c.sha && !CALLS_HELD().has(c.path) ? { ...c, harvesting: true } : c;
    const card = callCard({ id: 't-' + c.id, title: h.title || c.title, date: h.date || c.date, people: h.people,
      categories: h.categories, summary: h.summary, decisions: h.decisions, openQuestions: h.openQuestions,
      tasks: (h.tasks || []).map(x => ({ task: x.task, owner: x.owner, due: x.due })),
      harvestedAt: h.harvestedAt, harvestedBy: h.harvestedBy }, c.path);
    return { ...card, id: c.id, url: c.url || card.url };
  });
}
function CALLS_HELD() { return harvestedCalls().heldFiles; }

/* --------------------------------------------------------------------------- merge */

// The fields a board edit can change, the same set the page sends.
const TFIELDS = ['done', 't', 'm', 'chip', 'kind', 'track', 'owner', 'owners', 'lane', 'start', 'end',
  'est', 'estBy', 'after', 'notes', 'unscheduled', 'checkedBy', 'checkedOn', 'triage',
  'pri', 'priBy', 'priOn'];

function serialize(id, d) {
  const o = { id };
  for (const k of Object.keys(d || {})) {
    if (k === 'updatedAt') continue;
    if (k === 'createdAt') { const c = d[k]; if (c && c.toDate) o.createdAt = c.toDate().toISOString().slice(0, 10); continue; }  // who added it and when, on the card
    o[k] = d[k];
  }
  o.by = (d && d.by) || '';
  o.at = (d && d.at) || '';
  return o;
}

/* Repo task, then whatever the board has said about it on top, the way v4 laid board edits
   over its baked tasks. One exception: a line ticked [x] in the action list stays done even
   if an older board edit carried done:false, because the list is where the team closes work.
   Tasks made on the board (or seeded by Jay) have no repo line and are served as stored.
   Board records for repo ids that are no longer in the list are left out: the line moved to
   the archive or was reworded, and showing the old copy would show it twice. */
function mergeBoard(repo, docs) {
  const tasks = {};
  const repoIds = new Set();
  for (const r of repo.tasks || []) {
    repoIds.add(r.id);
    const f = docs[r.id];
    const t = { ...r, by: '', at: '' };
    if (f) {
      for (const k of TFIELDS) if (f[k] !== undefined) t[k] = f[k];
      if (f.deleted) t.deleted = true;
      t.by = f.by || ''; t.at = f.at || '';
      if (r.done) t.done = true;
    }
    tasks[r.id] = t;
  }
  for (const id of Object.keys(docs)) {
    if (repoIds.has(id)) continue;
    const f = docs[id];
    if (/^r[0-9a-f]{8}(-\d+)?$/.test(id) && !repo.failed) continue;   // gone from the list
    if (!f.t && !f.deleted) continue;                                  // an edit with no task
    tasks[id] = f;
  }
  return tasks;
}

/* --------------------------------------------------------------------------- writes */

function cleanTaskFields(f) {
  const out = {};
  if (f.done      !== undefined) out.done = !!f.done;
  if (f.t         !== undefined) out.t = clip(f.t, 300);
  if (f.m         !== undefined) out.m = clip(f.m, 4000);
  if (f.chip      !== undefined) out.chip = clip(f.chip, 80);
  if (f.kind      !== undefined) out.kind = clip(f.kind, 20);
  if (f.track     !== undefined) out.track = clip(f.track, 40);
  if (f.owner     !== undefined) out.owner = clip(f.owner, 40);
  if (f.owners    !== undefined) {
    const a = Array.isArray(f.owners) ? f.owners : [f.owners];
    out.owners = a.map(x => clip(x, 40)).filter(x => PEOPLE.includes(x)).slice(0, 8);
  }
  if (f.lane      !== undefined) out.lane = f.lane === null ? null : Math.max(1, Math.min(3, parseInt(f.lane, 10) || 0)) || null;
  if (f.start     !== undefined && (f.start === '' || isDate(f.start))) out.start = f.start;  // a half-typed date is ignored, never saved
  if (f.end       !== undefined && (f.end === '' || isDate(f.end))) out.end = f.end;  // a half-typed date is ignored, never saved
  if (f.est       !== undefined) out.est = f.est ? Math.max(0.25, Math.min(365, Number(f.est) || 0)) : null;
  if (f.estBy     !== undefined) out.estBy = clip(f.estBy, 40);
  if (f.after     !== undefined) {
    const a = Array.isArray(f.after) ? f.after : [];
    out.after = a.map(x => clip(x, 40)).filter(Boolean).slice(0, 20);
  }
  if (f.notes     !== undefined) {
    const a = Array.isArray(f.notes) ? f.notes : [];
    out.notes = a.map(x => clip(x, 400)).filter(Boolean).slice(0, 30);
  }
  if (f.url       !== undefined) out.url = /^https:\/\//.test(String(f.url)) ? clip(f.url, 400) : '';
  if (f.unscheduled !== undefined) out.unscheduled = !!f.unscheduled;
  if (f.checkedBy !== undefined) out.checkedBy = clip(f.checkedBy, 40);
  if (f.checkedOn !== undefined) out.checkedOn = clip(f.checkedOn, 20);
  if (f.triage    !== undefined) out.triage = !!f.triage;
  if (f.proposed  !== undefined) out.proposed = !!f.proposed;
  if (f.doing     !== undefined) out.doing = !!f.doing;  // Alex, 17 Nov: to do / doing / done
  if (f.doingOn   !== undefined) out.doingOn = isDate(f.doingOn) ? f.doingOn : '';
  if (f.pri       !== undefined) out.pri   = !!f.pri;
  if (f.priBy     !== undefined) out.priBy = clip(f.priBy, 40);
  if (f.priOn     !== undefined) out.priOn = isDate(f.priOn) ? f.priOn : '';
  return out;
}

function cleanPhaseFields(f) {
  const out = {};
  if (f.name  !== undefined) out.name  = clip(f.name, 120);
  if (f.what  !== undefined) out.what  = clip(f.what, 1200);
  if (f.made  !== undefined) out.made  = !!f.made;
  if (f.deleted !== undefined) out.deleted = !!f.deleted;
  if (f.after !== undefined) {
    const a = Array.isArray(f.after) ? f.after : [];
    out.after = a.map(x => clip(x, 40)).filter(Boolean).slice(0, 20);
  }
  if (f.start !== undefined && (f.start === '' || isDate(f.start))) out.start = f.start;  // a half-typed date is ignored, never saved
  if (f.end   !== undefined && (f.end === '' || isDate(f.end))) out.end = f.end;  // a half-typed date is ignored, never saved
  for (const k of ['drop', 'add']) {
    if (f[k] !== undefined) {
      const a = Array.isArray(f[k]) ? f[k] : [];
      out[k] = a.map(x => clip(x, 40)).filter(Boolean).slice(0, 200);
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- handler */

async function handle(req, res, db) {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.set('Cache-Control', 'no-store, max-age=0');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    return res.status(204).send('');
  }
  try {
    // A finished call from somebody's recorder: no sign-in, its own address token and signature.
    if (req.method === 'POST' && req.query && req.query.hook) return await REC.webhook(req, res, db);
    const actor = await resolveActor(req, (req.body || {}).key);
    if (!actor) return res.status(403).json({ error: 'sign in with an account on the NAO team list' });

    if (req.method === 'GET' && req.query && req.query.part === 'insights') {
      /* What the calls say, and every artifact the team has shared. Kept beside this function,
       * never in the page, and served only past the same sign-in as the tasks. */
      const read = f => { try { return require('./nao-data/' + f); } catch (e) { return null; } };
      const t = read('transcripts.json') || {}, a = read('artifacts.json') || {};
      const held = new Set(t.held || []);
      return res.json({
        synthesis: t.synthesis || null, generated: t.generated || '', commit: t.repoCommit || '',
        transcripts: (t.transcripts || []).filter(x => !held.has(x.id)),
        artifacts: a.artifacts || [], cheatsheets: read('cheatsheets.json'), actor: actor.label,
        teamTime: (read('team-time.json') || {}).url || '', // the NAO team calendar, its link kept off the page
      });
    }

    if (req.method === 'GET' && req.query && req.query.part === 'notes') {
      /* The note list, fetched once when somebody first searches, not with every board read. */
      const repo = await repoSnapshot(false);
      return res.json({ notes: repo.notes || [], waiting: repo.notesWaiting || 0, commit: repo.commit, actor: actor.label });
    }

    if (req.method === 'GET' && req.query && req.query.part === 'sheet') {
      /* One of the cheat sheet PDFs, by its listed file name only, past the same sign-in. */
      const list = ((require('./nao-data/cheatsheets.json') || {}).sheets || []).map(x => x.file);
      const f = String(req.query.file || '');
      if (!list.includes(f)) return res.status(404).json({ error: 'no such sheet' });
      res.set('Content-Type', 'application/pdf');
      res.set('Content-Disposition', 'inline; filename="' + f + '"');
      res.set('Cache-Control', 'private, no-store');
      return res.send(require('fs').readFileSync(require('path').join(__dirname, 'nao-data', 'cheatsheets', f)));
    }

    if (req.method === 'GET') {
      const [repo, ts, ps, tr, ds, aw, hs, tk] = await Promise.all([
        repoSnapshot(req.query && req.query.fresh === '1'),
        db.collection(TASKS).limit(2000).get(),
        db.collection(PHASES).limit(200).get(),
        db.collection(TRIAGE).limit(1000).get(),
        db.collection(DECIDE).limit(500).get(),
        db.collection(AWAY).limit(50).get(),
        db.collection(HARVESTS).limit(500).get(),
        db.collection(TRACKS_C).limit(100).get(),
      ]);
      const tracks = {};
      tk.docs.forEach(d => { if (!d.data().deleted) tracks[d.id] = serialize(d.id, d.data()); });
      const hv = {};
      hs.docs.forEach(d => { hv[d.id] = d.data(); });
      const docs = {}, phases = {}, triage = {}, decisions = {}, away = {};
      ts.docs.forEach(d => { docs[d.id] = serialize(d.id, d.data()); });
      ps.docs.forEach(d => { phases[d.id] = serialize(d.id, d.data()); });
      tr.docs.forEach(d => { triage[d.id] = serialize(d.id, d.data()); });
      ds.docs.forEach(d => { if (!d.data().deleted) decisions[d.id] = serialize(d.id, d.data()); });
      aw.docs.forEach(d => { if (!d.data().deleted) away[d.id] = serialize(d.id, d.data()); });
      const calls = harvestedCalls();
      const repoCards = withHarvests((repo.intake || []).filter(c => !calls.files.has(c.path)), hv).concat(calls.cards);
      const rec = await REC.forBoard(db, actor, hv, repoCards);
      return res.json({
        tasks: mergeBoard(repo, docs), phases, triage, decisions, away, tracks, recorders: rec.recorders,
        intake: sortCards(repoCards.filter(c => !rec.hide.has(c.id)).concat(rec.cards)),
        repo: { commit: repo.commit, read: repo.read, err: repo.err || '', truncated: !!repo.truncated,
          notes: (repo.notes || []).length },
        flags: repo.flags || [],
        actor: actor.label,
      });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST only' });

    const b = req.body || {};
    const action = b.action || '';
    const now = admin.firestore.FieldValue.serverTimestamp();
    const today = new Date().toISOString().slice(0, 10);
    const stamp = { by: actor.label, at: today, updatedAt: now };

    if (action === 'task' || action === 'add') {
      const id = clip(b.id || (b.task && b.task.id), 60);
      if (!id) return res.status(400).json({ error: 'id required' });
      const fields = cleanTaskFields(action === 'add' ? (b.task || {}) : (b.fields || {}));
      if (action === 'add' && !fields.t) return res.status(400).json({ error: 'a task needs some words' });
      if (!Object.keys(fields).length) return res.status(400).json({ error: 'no valid fields' });
      if (action === 'add') { fields.added = true; fields.addedBy = actor.label; fields.source = 'human'; fields.createdAt = now; }
      /* Jay, 23 Nov: nothing goes on the board without a person saying so. A task sent with the admin
       * key comes from a script (Claude), not from somebody at the board, so it waits in Transcripts,
       * under "Suggested by Claude", until one of the team presses "It is a task". */
      if (action === 'add' && actor.viaKey) { fields.triage = true; fields.proposed = true; fields.source = 'claude'; fields.addedBy = 'Claude'; }
      /* Alex, 3 Dec: tasks nobody touched showed "changed by Tree", and an old task showed as new.
       * A page re-sending what is already stored is not a change: only fields that really differ are
       * written and stamped, and a task keeps the day and the person it was first added by. */
      const ref = db.collection(TASKS).doc(id);
      const have = (await ref.get()).data() || null;
      let base = have || {};
      if (/^r[0-9a-f]{8}(-\d+)?$/.test(id)) {
        const repo = await repoSnapshot(false);
        base = { ...((repo.tasks || []).find(x => x.id === id) || {}), ...(have || {}) };
      }
      if (have && have.createdAt) { delete fields.createdAt; delete fields.addedBy; }
      const same = (x, y) => JSON.stringify(x === undefined ? null : x) === JSON.stringify(y === undefined ? null : y);
      const changed = {};
      for (const k of Object.keys(fields)) {
        if (['added', 'source', 'createdAt', 'addedBy'].includes(k) && have) continue;
        if (!same(fields[k], base[k])) changed[k] = fields[k];
      }
      if (!Object.keys(changed).length && (have || action === 'task'))
        return res.json({ ok: true, unchanged: true, task: serialize(id, have || {}), actor: actor.label });
      if (!have && action === 'add') Object.assign(changed, fields);
      await ref.set({ ...changed, ...stamp }, { merge: true });
      const out = await db.collection(TASKS).doc(id).get();
      return res.json({ ok: true, task: serialize(id, out.data()), actor: actor.label });
    }

    /* Tree, 3 Dec: a quick note or question on a task, from whoever is signed in. Appended, so
     * two people writing at once never overwrite each other. */
    if (action === 'say') {
      const id = clip(b.id, 60), text = clip(String(b.text || '').trim(), 1000);
      if (!id || !text) return res.status(400).json({ error: 'a note needs a task and some words' });
      const line = { by: actor.label, on: today, text, n: Date.now() };
      await db.collection(TASKS).doc(id).set({ talk: admin.firestore.FieldValue.arrayUnion(line) }, { merge: true });
      const out = await db.collection(TASKS).doc(id).get();
      return res.json({ ok: true, task: serialize(id, out.data()), actor: actor.label });
    }

    /* Alex, 3 Dec: a note added by mistake. Its writer can change or remove it. */
    if (action === 'resay' || action === 'unsay') {
      const id = clip(b.id, 60), n = Number(b.n), text = clip(String(b.text || '').trim(), 1000);
      if (!id || !n) return res.status(400).json({ error: 'which note?' });
      if (action === 'resay' && !text) return res.status(400).json({ error: 'a note needs some words' });
      const ref = db.collection(TASKS).doc(id);
      let err = '';
      await db.runTransaction(async tx => {
        const d = (await tx.get(ref)).data() || {};
        const talk = Array.isArray(d.talk) ? d.talk : [];
        const mine = talk.find(x => x && x.n === n);
        if (!mine) { err = 'that note is gone'; return; }
        if (mine.by !== actor.label) { err = 'only ' + mine.by + ' can change that note'; return; }
        tx.set(ref, { talk: action === 'unsay' ? talk.filter(x => x.n !== n)
          : talk.map(x => x.n === n ? { ...x, text, edited: today } : x) }, { merge: true });
      });
      if (err) return res.status(403).json({ error: err });
      const out = await ref.get();
      return res.json({ ok: true, task: serialize(id, out.data()), actor: actor.label });
    }

    if (action === 'delete') {
      const id = clip(b.id, 60);
      if (!id) return res.status(400).json({ error: 'id required' });
      await db.collection(TASKS).doc(id).set({ deleted: true, ...stamp }, { merge: true });
      return res.json({ ok: true, actor: actor.label });
    }

    if (action === 'phase') {
      const id = clip(b.id, 60);
      if (!id) return res.status(400).json({ error: 'id required' });
      const fields = cleanPhaseFields(b.fields || {});
      if (!Object.keys(fields).length) return res.status(400).json({ error: 'no valid fields' });
      await db.collection(PHASES).doc(id).set({ ...fields, ...stamp }, { merge: true });
      const out = await db.collection(PHASES).doc(id).get();
      return res.json({ ok: true, phase: serialize(id, out.data()), actor: actor.label });
    }

    /* A question the team has to settle, and where it stands. Kept beside the tasks so a
     * decision and the work it unblocks are read in the same place. */
    if (action === 'decision') {
      const id = clip(b.id, 60).replace(/[^a-z0-9-]/gi, '');
      if (!id) return res.status(400).json({ error: 'id required' });
      const f = b.fields || {}, out = {};
      if (f.q      !== undefined) out.q = clip(f.q, 300);
      if (f.note   !== undefined) out.note = clip(f.note, 2000);
      if (f.area   !== undefined) out.area = clip(f.area, 60);
      if (f.source !== undefined) out.source = clip(f.source, 300);
      if (f.due    !== undefined) out.due = isDate(f.due) ? f.due : '';
      if (f.status !== undefined) out.status = DSTATUS.includes(f.status) ? f.status : 'open';
      if (f.who    !== undefined) out.who = (Array.isArray(f.who) ? f.who : []).filter(x => PEOPLE.includes(x)).slice(0, 12);
      if (f.deleted !== undefined) out.deleted = !!f.deleted;
      if (!Object.keys(out).length) return res.status(400).json({ error: 'no valid fields' });
      const ref = db.collection(DECIDE).doc(id);
      if (!(await ref.get()).exists) { if (!out.q) return res.status(400).json({ error: 'a decision needs a question' }); out.addedBy = actor.label; }
      await ref.set({ ...out, ...stamp }, { merge: true });
      return res.json({ ok: true, decision: serialize(id, (await ref.get()).data()), actor: actor.label });
    }

    /* Who is away and until when, so their work reads as waiting, not late. */
    if (action === 'away') {
      const name = clip(b.id, 40);
      if (!PEOPLE.includes(name) || name === 'Team') return res.status(400).json({ error: 'not someone on the board' });
      const f = b.fields || {};
      const out = f.deleted ? { deleted: true } : { until: isDate(f.until) ? f.until : '', note: clip(f.note, 120), deleted: false };
      await db.collection(AWAY).doc(name).set({ ...out, ...stamp }, { merge: true });
      return res.json({ ok: true, actor: actor.label });
    }

    if (action === 'triage') {
      const id = clip(b.id, 60);
      const verdict = String(b.verdict || '').toLowerCase();
      if (!id) return res.status(400).json({ error: 'id required' });
      if (verdict === 'clear') {
        await db.collection(TRIAGE).doc(id).delete();
        return res.json({ ok: true, cleared: true, actor: actor.label });
      }
      if (!['keep', 'drop', 'evidence'].includes(verdict))
        return res.status(400).json({ error: 'verdict must be keep|drop|evidence|clear' });
      await db.collection(TRIAGE).doc(id).set({ verdict, note: clip(b.note, 400), ...stamp }, { merge: true });
      const ref = db.collection(TASKS).doc(id);
      if (verdict === 'keep') {
        const fields = { triage: false, proposed: false, deleted: false, checkedBy: actor.label, checkedOn: today, ...stamp };
        // Keeping a transcript card puts a task on the board to harvest it, once.
        if (/^h[0-9a-f]{8}$/.test(id)) {
          const have = await ref.get();
          if (!have.exists || !(have.data() || {}).t) {
            const repo = await repoSnapshot(false);
            const card = (repo.intake || []).find(c => c.id === id);
            if (card) Object.assign(fields, {
              t: clip('Harvest the transcript: ' + card.title, 300),
              m: clip([card.date, card.participants.join(', '), card.folder].filter(Boolean).join(' · '), 4000),
              url: card.url, track: classifyTrack(card.title, card.folder), kind: 'needed',
              chip: 'to harvest', source: 'transcript', owner: 'unassigned', owners: [],
              start: today, end: '', notes: [], tools: [], added: true, addedBy: actor.label, createdAt: now,
            });
          }
        }
        await ref.set(fields, { merge: true });
      } else if (verdict === 'drop') {
        await ref.set({ deleted: true, triage: false, ...stamp }, { merge: true });
      } else {
        await ref.set({ triage: true, deleted: false, ...stamp }, { merge: true });
      }
      const out = await db.collection(TRIAGE).doc(id).get();
      return res.json({ ok: true, decision: serialize(id, out.data()), actor: actor.label });
    }

    /* A new task category: a column on the board for everyone. Renaming or removing one is a
     * soft change, kept for the record; tasks already in it keep their category id. */
    if (action === 'track') {
      const id = clip(b.id, 40).replace(/[^a-z0-9-]/gi, '');
      if (!id) return res.status(400).json({ error: 'id required' });
      const f = b.fields || {}, out = {};
      if (f.name !== undefined) out.name = clip(f.name, 60);
      if (f.deleted !== undefined) out.deleted = !!f.deleted;
      if (!Object.keys(out).length || out.name === '') return res.status(400).json({ error: 'a category needs a name' });
      await db.collection(TRACKS_C).doc(id).set({ ...out, ...stamp }, { merge: true });
      return res.json({ ok: true, actor: actor.label });
    }

    /* Connecting, changing or disconnecting a recorder, and showing a held call to the team. */
    if (action === 'recorder') {
      try { return res.json({ ok: true, ...(await REC.action(db, b, actor)), actor: actor.label }); }
      catch (e) { return res.status(400).json({ error: String((e && e.message) || e) }); }
    }

    /* "Harvest it now": read one waiting transcript at once instead of at the next half hour. */
    if (action === 'harvest') {
      const id = clip(b.id, 40);
      const card = (await waitingCards(db, true)).find(c => c.id === id);
      if (!card) return res.json({ ok: true, already: true, actor: actor.label });
      const doc = await harvestCard(db, card, actor.label);
      return res.json({ ok: true, tasks: doc.tasks.length, actor: actor.label });
    }

    return res.status(400).json({ error: 'unknown action' });
  } catch (e) {
    console.error('nao-board-store failed:', String((e && e.message) || e), process.env.NAO_DEBUG ? e.stack : '');
    return res.status(500).json({ error: 'the board store failed' });
  }
}

const NOTE = require('./nao-notes');
NOTE.init({ gh, parseFrontmatter, admin });
const REC = require('./nao-recorders');
REC.init({ admin, clip, isDate, hash8, peopleByEmail: PEOPLE_BY_EMAIL, callCard, harvest: harvestCard, ghPut,
  adminKey: () => GARDEN_ADMIN_KEY.value() });

exports.naoBoardStore = onRequest(
  { secrets: [GARDEN_ADMIN_KEY, NAO_GH_TOKEN, OPENROUTER_KEY], timeoutSeconds: 300, memory: '256MiB' },
  (req, res) => handle(req, res, admin.firestore())
);

/* Every half hour: harvest whatever new transcripts have landed in the repo, a few at a time. */
exports.naoHarvest = onSchedule(
  { schedule: 'every 30 minutes', timeZone: 'Europe/Amsterdam', secrets: [NAO_GH_TOKEN, OPENROUTER_KEY],
    timeoutSeconds: 540, memory: '512MiB', retryCount: 0 },
  async () => {
    const db = admin.firestore();
    const todo = (await waitingCards(db, true)).slice(0, 6);
    for (const c of todo) {
      try { const d = await harvestCard(db, c, 'the harvester'); console.log('harvested', c.id, d.tasks.length, 'tasks'); }
      catch (e) { console.error('harvest failed for', c.id, String((e && e.message) || e)); }
    }
    try { await REC.sweep(db); } catch (e) { console.error('recorder sweep failed', String((e && e.message) || e)); }
  }
);

// For the local harness only. Firebase deploys what index.js exports, which is naoBoardStore.
exports._internals = {
  parseActionItems, parseFrontmatter, triageCard, isTranscriptCandidate, sortCards, harvestedCalls,
  callCard, withHarvests, looseJson, waitingCards, harvestCard, REC, NOTE,
  classifyTrack, mergeBoard, readRepo, repoSnapshot, handle, resolveActor,
  _resetCache: () => { CACHE = null; FM_BY_SHA.clear(); ACTION_BY_SHA = { sha: '', tasks: [] }; },
};
