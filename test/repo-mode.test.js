/* repo-mode.test.js - the page's data layer (repo-mode.js) on its own, in Node, against the
 * stand-in GitHub. It checks what each change on the board writes into board.json, including
 * two people saving at once. No browser needed. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeWorld } = require('./helpers/world');
const { start, SITE } = require('./serve');

/* repo-mode.js loaded the way the page loads it, with a stand-in window. */
function loadRepoMode(base, opts) {
  opts = opts || {};
  const store = { nao_gh_token: 'test-token-not-real', nao_gh_label: opts.label || 'Simon', nao_board_key: 'repo' };
  const window = {
    location: new URL(base),
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    fetch: (u, o) => fetch(u, o),
  };
  const ctx = vm.createContext({
    window, localStorage: window.localStorage, location: window.location, document: { addEventListener() {}, getElementById: () => null },
    fetch: window.fetch, URL, Response, TextEncoder, TextDecoder, atob, btoa, crypto: globalThis.crypto, setTimeout, console, Promise, Date, JSON,
  });
  vm.runInContext(fs.readFileSync(path.join(SITE, 'config.js'), 'utf8'), ctx);   // sets window.NAO_CONFIG
  window.NAO_CONFIG.api = base + 'gh';
  if (opts.lockKey) window.NAO_CONFIG.lockKey = opts.lockKey;
  vm.runInContext(fs.readFileSync(path.join(SITE, 'repo-mode.js'), 'utf8'), ctx);
  const api = async (method, body, query) => {
    const r = await ctx.window.fetch(base + 'api/nao-board' + (query || ''), method === 'POST' ? { method, body: JSON.stringify(body) } : {});
    return { status: r.status, body: await r.json() };
  };
  return { api, store };
}

test('what each change on the board writes', async (t) => {
  const w = makeWorld();
  const s = await start({ data: w.data, lockKey: w.lockKey });
  t.after(async () => { await s.close(); w.cleanup(); });
  const simon = loadRepoMode(s.url, { lockKey: w.lockKey });
  const board = () => w.read('board.json');
  const task = id => board().tasks[id];
  const repoId = w.read('repo.json').repoTasks.find(x => x.t === 'Write the launch story').id;

  await t.test('reading merges the action list with what the board said', async () => {
    const r = await simon.api('GET');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.actor, 'Simon');
    assert.ok(r.body.tasks[repoId], 'an action-list task');
    assert.ok(r.body.tasks.d1, 'a task typed on the board');
    assert.strictEqual(r.body.intake.length, 2);
  });

  await t.test('add: stamped with who and when', async () => {
    const r = await simon.api('POST', { action: 'add', task: { id: 'utest1', t: 'Book the room', track: 'opening' } });
    assert.strictEqual(r.status, 200);
    const x = task('utest1');
    assert.strictEqual(x.addedBy, 'Simon'); assert.strictEqual(x.by, 'Simon'); assert.strictEqual(x.source, 'human'); assert.ok(x.createdAt);
  });

  await t.test('editing an action-list task keeps only what changed', async () => {
    await simon.api('POST', { action: 'task', id: repoId, fields: { owner: 'Simon', owners: ['Simon'], t: 'Write the launch story' } });
    const x = task(repoId);
    assert.strictEqual(x.owner, 'Simon');
    assert.ok(!('t' in x), 'the unchanged title is not copied in');
  });

  await t.test('sending what is already there is not a change', async () => {
    const before = fs.readFileSync(path.join(w.data, 'board.json'), 'utf8');
    const r = await simon.api('POST', { action: 'task', id: repoId, fields: { owner: 'Simon' } });
    assert.strictEqual(r.body.unchanged, true);
    assert.strictEqual(fs.readFileSync(path.join(w.data, 'board.json'), 'utf8'), before);
  });

  await t.test('notes on a task: only their writer can change them', async () => {
    await simon.api('POST', { action: 'say', id: 'utest1', text: 'Asked the venue.' });
    const n = task('utest1').talk[0].n;
    const jay = loadRepoMode(s.url, { label: 'Jay' });
    assert.strictEqual((await jay.api('POST', { action: 'resay', id: 'utest1', n, text: 'mine now' })).status, 403);
    assert.strictEqual((await simon.api('POST', { action: 'resay', id: 'utest1', n, text: 'Booked.' })).status, 200);
    assert.strictEqual(task('utest1').talk[0].text, 'Booked.');
  });

  await t.test('keeping a transcript card puts a harvest task on the board', async () => {
    const card = w.read('repo.json').intake[0];
    await simon.api('POST', { action: 'triage', id: card.id, verdict: 'keep', note: 'worth it' });
    assert.strictEqual(board().triage[card.id].verdict, 'keep');
    assert.match(task(card.id).t, /^Harvest the transcript: /);
  });

  await t.test('decisions, phases, away, categories, delete', async () => {
    await simon.api('POST', { action: 'decision', id: 'q2', fields: { q: 'Weekly call?', status: 'open' } });
    await simon.api('POST', { action: 'phase', id: 'chrysalis', fields: { name: 'Season one' } });
    await simon.api('POST', { action: 'away', id: 'Jay', fields: { until: '2027-01-05', note: 'holiday' } });
    await simon.api('POST', { action: 'track', id: 'tech', fields: { name: 'Tech' } });
    await simon.api('POST', { action: 'delete', id: 'utest1' });
    const b = board();
    assert.strictEqual(b.decisions.q2.q, 'Weekly call?');
    assert.strictEqual(b.phases.chrysalis.name, 'Season one');
    assert.strictEqual(b.away.Jay.until, '2027-01-05');
    assert.strictEqual(b.tracks.tech.name, 'Tech');
    assert.strictEqual(b.tasks.utest1.deleted, true, 'a delete is soft, kept for the record');
  });

  await t.test('a recorder key is locked before it is saved, and only the worker key opens it', async () => {
    const r = await simon.api('POST', { action: 'recorder', op: 'connect', provider: 'fathom', apiKey: 'fathom-key-not-real-123' });
    assert.strictEqual(r.status, 200);
    assert.ok(!fs.readFileSync(path.join(w.data, 'board.json'), 'utf8').includes('fathom-key-not-real-123'));
    const crypto = require('crypto');
    const locked = board().recorders[r.body.id].keyLocked;
    const plain = crypto.privateDecrypt({ key: w.privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(locked, 'base64'));
    assert.strictEqual(plain.toString(), 'fathom-key-not-real-123');
  });

  await t.test('two people saving at once: both changes land', async () => {
    const jay = loadRepoMode(s.url, { label: 'Jay' });
    const [a, b] = await Promise.all([
      simon.api('POST', { action: 'add', task: { id: 'race1', t: 'From Simon' } }),
      jay.api('POST', { action: 'add', task: { id: 'race2', t: 'From Jay' } }),
    ]);
    assert.strictEqual(a.status, 200); assert.strictEqual(b.status, 200);
    assert.ok(task('race1') && task('race2'));
    assert.strictEqual(task('race2').addedBy, 'Jay');
  });

  await t.test('bad changes are refused', async () => {
    assert.strictEqual((await simon.api('POST', { action: 'add', task: { id: 'x' } })).status, 400);
    assert.strictEqual((await simon.api('POST', { action: 'triage', id: 'x', verdict: 'maybe' })).status, 400);
    assert.strictEqual((await simon.api('POST', { action: 'nonsense' })).status, 400);
  });
});
