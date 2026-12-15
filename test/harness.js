// Local harness for nao-board-store.js. Nothing here touches GitHub, Firestore or Firebase Auth:
// fetch is stubbed to serve a local clone of NAO_Shared, Firestore is an in-memory map, and
// verifyIdToken is replaced. Run from ~/nao-board-staging:
//
//   NODE_PATH=~/canopy-mycelial/functions/node_modules node test/harness.js <path-to-NAO_Shared-clone>
//
// It prints the parser counts, exercises GET/POST through the real handler, and writes
// test/fixture-board.json (real NAO text: local only, never copy it under public/).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CLONE = process.argv[2];
if (!CLONE || !fs.existsSync(path.join(CLONE, '0.5 Action Items.md'))) {
  console.error('usage: node test/harness.js <path to a NAO_Shared clone>'); process.exit(2);
}

/* ---- fetch stub: GitHub REST API over the local clone ---- */
const files = [];
(function walk(dir, rel) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git') continue;
    const p = path.join(dir, e.name), r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) walk(p, r); else files.push(r);
  }
})(CLONE, '');
const bySha = {};
const tree = files.map(r => {
  const buf = fs.readFileSync(path.join(CLONE, r));
  const sha = crypto.createHash('sha1').update('blob ' + buf.length + '\0').update(buf).digest('hex');
  bySha[sha] = buf.toString('utf8');
  return { path: r, type: 'blob', sha };
});
let ghCalls = 0, sawToken = '';
global.fetch = async (url, opts) => {
  ghCalls++;
  sawToken = ((opts || {}).headers || {}).Authorization || '';
  const u = new URL(url);
  const m = u.pathname.match(/^\/repos\/treedeerheart\/NAO_Shared(\/.*)$/);
  if (!m) return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  if (m[1] === '/git/trees/main') return { ok: true, status: 200, json: async () => ({ sha: 'localclone', tree, truncated: false }) };
  const b = m[1].match(/^\/git\/blobs\/([0-9a-f]{40})$/);
  if (b && bySha[b[1]] !== undefined) return { ok: true, status: 200, text: async () => bySha[b[1]] };
  return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
};
process.env.NAO_GH_TOKEN = 'test-token-not-real';
process.env.GARDEN_ADMIN_KEY = 'test-admin-key';

/* ---- auth stub ---- */
const admin = require('firebase-admin');
const TOKENS = {
  'tok-alex': { email: 'alex@example.com', email_verified: true },
  'tok-stranger': { email: 'someone@example.com', email_verified: true },
  'tok-unverified': { email: 'tree@example.com', email_verified: false },
};
// firebase-admin exposes auth as a getter, so it is redefined rather than assigned.
Object.defineProperty(admin, 'auth', { configurable: true, value: () => ({ verifyIdToken: async (t) => { if (TOKENS[t]) return TOKENS[t]; throw new Error('bad token'); } }) });

const store = require(path.join(__dirname, '..', 'functions', 'agents', 'nao-board-store.js'));
const I = store._internals;

/* ---- Firestore stub ---- */
const DB = {};
function col(name) {
  DB[name] = DB[name] || {};
  const c = DB[name];
  return {
    limit: () => ({ get: async () => ({ docs: Object.keys(c).map(id => ({ id, data: () => c[id] })) }) }),
    doc: (id) => ({
      get: async () => ({ exists: !!c[id], data: () => c[id] }),
      set: async (v, o) => { const clean = {}; for (const k in v) if (k !== 'updatedAt' && k !== 'createdAt') clean[k] = v[k];
        c[id] = (o && o.merge) ? { ...(c[id] || {}), ...clean } : clean; },
      delete: async () => { delete c[id]; },
    }),
  };
}
const db = { collection: col };
Object.defineProperty(admin, 'firestore', { configurable: true, value: Object.assign(() => db, { FieldValue: { serverTimestamp: () => 'TS' } }) });

function call(method, { auth, key, body, query } = {}) {
  return new Promise((resolve) => {
    const res = {
      _s: 200, headers: {},
      set(k, v) { this.headers[k] = v; return this; },
      status(s) { this._s = s; return this; },
      json(j) { resolve({ status: this._s, body: j }); },
      send(x) { resolve({ status: this._s, body: x }); },
    };
    const req = { method, headers: auth ? { authorization: 'Bearer ' + auth } : {}, query: { ...(query || {}), ...(key ? { key } : {}) }, body: body || {} };
    I.handle(req, res, db);
  });
}

(async () => {
  let fail = 0;
  const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fail++; };

  const repo = await I.readRepo();
  console.log('action-list tasks:', repo.tasks.length, ' done:', repo.tasks.filter(t => t.done).length);
  console.log('triage cards (not harvested):', repo.intake.length);
  check(repo.tasks.length === 51, 'parser finds 51 action items');
  check(new Set(repo.tasks.map(t => t.id)).size === repo.tasks.length, 'task ids are unique');
  check(sawToken === 'Bearer test-token-not-real', 'token is sent as a bearer header');

  const byTrack = {}; repo.tasks.forEach(t => { byTrack[t.track] = (byTrack[t.track] || 0) + 1; });
  console.log('by column:', JSON.stringify(byTrack));
  const byOwner = {}; repo.tasks.forEach(t => { const k = t.owners.join('+') || 'unassigned'; byOwner[k] = (byOwner[k] || 0) + 1; });
  console.log('by owner:', JSON.stringify(byOwner));
  console.log('newest triage cards:'); repo.intake.slice(0, 5).forEach(c => console.log('  ' + c.t));

  // Compare owners with the Python reference output, if it is next to the clone.
  const ref = path.join(CLONE, '..', 'pm', 'nao-repo-items.json');
  if (fs.existsSync(ref)) {
    const R = JSON.parse(fs.readFileSync(ref, 'utf8'));
    let same = 0;
    R.forEach((r, i) => {
      const mine = repo.tasks[i]; if (!mine) return;
      const want = r.owner === 'Unassigned' || r.owner === 'Portal build list' ? '' : (r.owner === 'Fundraising team' ? 'Team' : r.owner);
      if ((mine.ownerRaw === 'Fundraising team' ? 'Team' : mine.ownerRaw) === want) same++;
      else console.log('  owner differs at ' + i + ': ref "' + r.owner + '" vs "' + mine.ownerRaw + '"');
    });
    check(same === R.length, 'owners match the Python reference (' + same + '/' + R.length + ')');
  }
  const sample = repo.tasks.find(t => /legal check/i.test(t.t));
  if (sample) console.log('sample:', JSON.stringify(sample));
  check(repo.tasks.every(t => !/NAO_\d{4}/.test(t.m) && !/\[\[/.test(t.m + t.t)), 'no session codes or wiki links left in text');

  // ---- through the handler ----
  check((await call('GET')).status === 403, 'GET with no sign-in is refused');
  check((await call('GET', { auth: 'tok-stranger' })).status === 403, 'GET by someone not on the list is refused');
  check((await call('GET', { auth: 'tok-unverified' })).status === 403, 'GET with an unverified email is refused');
  check((await call('GET', { key: 'wrong' })).status === 403, 'GET with a wrong key is refused');
  const g1 = await call('GET', { auth: 'tok-alex' }); 
  check(g1.status === 200 && g1.body.actor === 'Alex', 'GET by Alex is accepted and labelled Alex');
  check(Object.keys(g1.body.tasks).length === 51, 'GET serves the 51 repo tasks');
  check(g1.body.intake.length === repo.intake.length, 'GET serves the triage lane');

  const first = repo.tasks.find(t => !t.done);
  await call('POST', { auth: 'tok-alex', body: { action: 'task', id: first.id, fields: { owner: 'Jay', owners: ['Jay', 'Kaliya'], end: '2026-11-20', done: true } } });
  const g2 = await call('GET', { key: 'test-admin-key' });
  const e = g2.body.tasks[first.id];
  check(e.owner === 'Jay' && e.owners.join() === 'Jay' && e.end === '2026-11-20' && e.done === true && e.by === 'Alex',
    'a board edit overrides repo fields, drops names not on the team, and is stamped');
  check(g2.body.actor === 'Jay', 'the admin key signs in as Jay');

  await call('POST', { auth: 'tok-alex', body: { action: 'add', task: { id: 'utest1', t: 'Book the room', track: 'opening' } } });
  const card = repo.intake[0];
  await call('POST', { auth: 'tok-alex', body: { action: 'triage', id: card.id, verdict: 'keep', note: 'worth it' } });
  const g3 = await call('GET', { auth: 'tok-alex' });
  check(!!g3.body.tasks.utest1 && g3.body.tasks.utest1.addedBy === 'Alex', 'a task added on the board is kept');
  check(g3.body.tasks[card.id] && /^Harvest the transcript: /.test(g3.body.tasks[card.id].t), 'keeping a transcript card puts a harvest task on the board');
  check(g3.body.triage[card.id].verdict === 'keep' && g3.body.triage[card.id].by === 'Alex', 'the verdict is stored and stamped');
  check(Object.keys(DB).every(n => /^nao_board_/.test(n)), 'only nao_board_* collections were written: ' + Object.keys(DB).join(', '));

  // An orphaned board record for a repo id no longer in the list is not served.
  DB.nao_board_tasks.rdeadbeef = { t: 'old wording', by: 'Alex', at: '2026-11-01' };
  const g4 = await call('GET', { auth: 'tok-alex' });
  check(!g4.body.tasks.rdeadbeef, 'a board record for a line gone from the list is not shown twice');

  // fixture for the page render test (real NAO text, local only)
  fs.writeFileSync(path.join(__dirname, 'fixture-board.json'), JSON.stringify(g1.body));
  console.log('GitHub calls made (stubbed):', ghCalls);
  console.log(fail ? fail + ' FAILED' : 'ALL PASSED');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
