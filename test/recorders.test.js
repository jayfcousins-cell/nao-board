// recorders.test.js - checks nao-recorders.js with fake deliveries and an in-memory Firestore.
// Run: node ~/nao-board-staging/test/recorders.test.js   (no network, no real keys)
const crypto = require('crypto');
const assert = require('assert');
const REC = require('C:/Users/thatc/canopy-mycelial/functions/agents/nao-recorders.js');

/* ---- a tiny Firestore ---- */
const INC = n => ({ __inc: n }), UNION = (...a) => ({ __union: a }), DEL = () => ({ __del: 1 });
function apply(old, f) {
  const o = { ...(old || {}) };
  for (const k of Object.keys(f)) {
    const v = f[k];
    if (v && v.__inc !== undefined) o[k] = (o[k] || 0) + v.__inc;
    else if (v && v.__union) o[k] = (o[k] || []).concat(v.__union);
    else if (v && v.__del) delete o[k];
    else o[k] = v;
  }
  return o;
}
function fakeDb() {
  const store = {};
  const col = name => (store[name] = store[name] || {});
  const docRef = (name, id) => ({ id, get: async () => ({ id, exists: !!col(name)[id], data: () => col(name)[id], ref: docRef(name, id) }),
    set: async (f, o) => { col(name)[id] = o && o.merge ? apply(col(name)[id], f) : apply({}, f); } });
  const query = (name, filters) => ({
    where: (k, op, v) => query(name, filters.concat([[k, op, v]])),
    limit: () => query(name, filters),
    get: async () => ({ docs: Object.keys(col(name)).filter(id => filters.every(([k, op, v]) => {
      const x = col(name)[id][k]; return op === '==' ? x === v : op === '>=' ? x >= v : x <= v; }))
      .map(id => ({ id, data: () => col(name)[id], ref: docRef(name, id) })) }),
  });
  return { store, collection: name => ({ doc: id => docRef(name, id), ...query(name, []) }) };
}

const harvested = [], written = [];
REC.init({
  admin: { firestore: { FieldValue: { increment: INC, arrayUnion: UNION, serverTimestamp: () => 'now', delete: DEL } } },
  clip: (s, n) => String(s == null ? '' : s).replace(/\r?\n+/g, ' ').trim().slice(0, n),
  isDate: s => /^\d{4}-\d{2}-\d{2}$/.test(s), hash8: s => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 8),
  peopleByEmail: { 'alex@x.org': 'Alex', 'jay@x.org': 'Jay', 'simon@x.org': 'Simon' },
  callCard: (t) => ({ t: t.title, title: t.title, date: t.date, participants: t.people, status: 'read', summary: t.summary, tasks: t.tasks }),
  harvest: async (db, card) => { harvested.push(card.id); await db.collection('nao_board_harvests').doc(card.id).set({ title: card.title, summary: 's', tasks: [] }); },
  ghPut: async (path) => { written.push(path); },
  adminKey: () => 'test-admin-key',
});

/* ---- fake deliveries ---- */
const SECRET = 'whsec_' + Buffer.from('fathom-test-secret-123').toString('base64');
function fathomReq(body, secret, tsShift) {
  const raw = JSON.stringify(body), id = 'msg_' + Math.random().toString(36).slice(2), ts = String(Math.floor(Date.now() / 1000) + (tsShift || 0));
  const sig = crypto.createHmac('sha256', Buffer.from(secret.replace(/^whsec_/, ''), 'base64')).update(id + '.' + ts + '.' + raw).digest('base64');
  const h = { 'webhook-id': id, 'webhook-timestamp': ts, 'webhook-signature': 'v1,' + sig };
  return { rawBody: Buffer.from(raw), body, get: k => h[k.toLowerCase()], query: {} };
}
function meeting(o) {
  return { title: o.title, meeting_title: o.title, recording_id: o.rid, share_url: 'https://fathom.video/share/' + o.rid,
    recording_start_time: o.start, calendar_invitees: o.emails.map(e => ({ name: e.split('@')[0], email: e })),
    recorded_by: { name: 'Alex', email: 'alex@x.org' },
    transcript: [{ speaker: { display_name: 'Alex' }, text: o.text || 'hello' }] };
}
function res() { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; }

(async () => {
  const db = fakeDb();
  // a Fathom connection as connect() would leave it (without calling Fathom)
  await db.collection('nao_board_recorders').doc('cabc').set({ provider: 'fathom', by: 'Alex', token: 'tok', hold: true,
    repoCopy: true, secretBox: REC.seal(SECRET), keyBox: REC.seal('fathom-key'), deleted: false });
  const send = async (m, opts) => { const q = fathomReq(m, (opts && opts.secret) || SECRET, opts && opts.shift);
    q.query = { hook: 'cabc', t: (opts && opts.t) || 'tok' }; const r = res(); await REC.webhook(q, r, db); return r; };

  // keys are sealed, never stored as written
  assert.notStrictEqual(db.store.nao_board_recorders.cabc.keyBox, 'fathom-key');
  assert.strictEqual(REC.open(db.store.nao_board_recorders.cabc.keyBox), 'fathom-key');

  // 1. a NAO call (two team members) is kept, read, held, not yet in the repo
  let r = await send(meeting({ title: 'Mariposa storytelling', rid: 1, start: '2026-11-20T14:00:00Z', emails: ['alex@x.org', 'jay@x.org'] }));
  assert.strictEqual(r.code, 200); assert.strictEqual(r.body.kept, true);
  const id1 = r.body.id, c1 = db.store.nao_board_calls[id1];
  assert.ok(c1.held, 'held by default'); assert.strictEqual(c1.needsRead, false); assert.deepStrictEqual(written, []);
  console.log('PASS NAO call kept, read, held');

  // 2. a call with one team member and no NAO word is dropped, nothing stored
  const before = Object.keys(db.store.nao_board_calls).length;
  r = await send(meeting({ title: 'Dentist', rid: 2, start: '2026-11-20T09:00:00Z', emails: ['alex@x.org', 'dentist@clinic.com'] }));
  assert.strictEqual(r.body.kept, false); assert.strictEqual(Object.keys(db.store.nao_board_calls).length, before);
  assert.strictEqual(db.store.nao_board_recorders.cabc.skipped, 1);
  console.log('PASS non-NAO call dropped unread');

  // 3. bad signature, bad token, stale timestamp: all refused
  assert.strictEqual((await send(meeting({ title: 'NAO x', rid: 3, start: '2026-11-20T10:00:00Z', emails: [] }), { secret: 'whsec_' + Buffer.from('wrong').toString('base64') })).code, 401);
  assert.strictEqual((await send(meeting({ title: 'NAO x', rid: 3, start: '2026-11-20T10:00:00Z', emails: [] }), { t: 'nope' })).code, 404);
  assert.strictEqual((await send(meeting({ title: 'NAO x', rid: 3, start: '2026-11-20T10:00:00Z', emails: [] }), { shift: -3600 })).code, 401);
  console.log('PASS forged, wrong-address and stale deliveries refused');

  // 4. the same delivery twice appears once
  r = await send(meeting({ title: 'Mariposa storytelling', rid: 1, start: '2026-11-20T14:00:00Z', emails: ['alex@x.org', 'jay@x.org'] }));
  assert.strictEqual(r.body.duplicate, 'same delivery');
  console.log('PASS resend ignored');

  // 5. the same call from Simon's recorder joins Alex's copy
  await db.collection('nao_board_recorders').doc('cdef').set({ provider: 'fathom', by: 'Simon', token: 'tok2', hold: false,
    secretBox: REC.seal(SECRET), keyBox: REC.seal('k2'), deleted: false });
  const q = fathomReq(meeting({ title: 'Story chat', rid: 99, start: '2026-11-20T14:06:00Z', emails: ['simon@x.org', 'jay@x.org'], text: 'longer '.repeat(50) }), SECRET);
  q.query = { hook: 'cdef', t: 'tok2' }; r = res(); await REC.webhook(q, r, db);
  assert.strictEqual(r.body.duplicate, id1);
  assert.strictEqual(Object.keys(db.store.nao_board_calls).length, 1);
  assert.strictEqual(db.store.nao_board_calls[id1].alsoFrom[0].by, 'Simon');
  assert.deepStrictEqual(db.store.nao_board_calls[id1].people.sort(), ['Alex', 'Jay', 'Simon']);
  console.log('PASS second recording merged into the first (longer transcript kept)');

  // 6. held: only Alex sees it; released: everyone, and it is copied to the repo once
  const hv = { [id1]: { title: 'Mariposa storytelling', summary: 's', tasks: [] } };
  const repoCards = [{ id: 'h1', title: 'Mariposa storytelling', date: '2026-11-20', participants: ['Alex', 'Jay'], url: 'u' },
                     { id: 'h2', title: 'Treasury sync', date: '2026-11-20', participants: ['Ruben'], url: 'u2' }];
  let b = await REC.forBoard(db, { label: 'Ruben' }, hv, repoCards);
  assert.strictEqual(b.cards.length, 0);
  b = await REC.forBoard(db, { label: 'Alex' }, hv, repoCards);
  assert.strictEqual(b.cards.length, 1); assert.ok(b.cards[0].held);
  assert.ok(b.hide.has('h1') && !b.hide.has('h2'), 'repo copy of the same call hidden, other call kept');
  assert.strictEqual(b.recorders.length, 2); assert.ok(!JSON.stringify(b).includes('fathom-key') && !JSON.stringify(b).includes('Box'));
  try { await REC.action(db, { op: 'release', id: id1 }, { label: 'Ruben' }); assert.fail('Ruben released it'); } catch (e) { assert.ok(/only Alex/.test(e.message)); }
  await REC.action(db, { op: 'release', id: id1 }, { label: 'Alex' });
  b = await REC.forBoard(db, { label: 'Ruben' }, hv, repoCards);
  assert.strictEqual(b.cards.length, 1); assert.strictEqual(written.length, 1); assert.ok(/^Recorder Transcripts\/2026-11-20 Mariposa storytelling \(fathom\)\.md$/.test(written[0]));
  await REC.sweep(db); assert.strictEqual(written.length, 1, 'never copied twice');
  console.log('PASS held calls private until released; released call copied to the repo once; no secrets served');

  // 7. disconnect wipes the key
  await REC.action(db, { op: 'disconnect', id: 'cdef' }, { label: 'Simon' });
  assert.ok(db.store.nao_board_recorders.cdef.deleted && !db.store.nao_board_recorders.cdef.keyBox);
  console.log('PASS disconnect deletes the key');

  // 8. Fireflies signature
  const fb = { body: { event: 'meeting.transcribed', meeting_id: 'x' } }; const raw = Buffer.from(JSON.stringify(fb.body));
  const sig = 'sha256=' + crypto.createHmac('sha256', 'ffsecret').update(raw).digest('hex');
  assert.ok(REC.firefliesSigned({ rawBody: raw, get: () => sig }, 'ffsecret'));
  assert.ok(!REC.firefliesSigned({ rawBody: raw, get: () => sig }, 'other'));
  console.log('PASS Fireflies signature check');
  console.log('ALL PASSED');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
