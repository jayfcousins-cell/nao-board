// nao-recorders.js - calls arrive on the NAOMS board straight from people's call recorders
// (Fathom, Fireflies), a few minutes after the call ends, with no repo step.
//
// Anyone signed in to the board can connect their own recorder by pasting its access key into
// the Transcripts tab. The key is kept encrypted in Firestore (nao_board_recorders) and never
// sent back to any browser. For Fathom the board registers the delivery address itself; for
// Fireflies the person pastes the address and signing secret into Fireflies' webhook page.
//
// When a call arrives:
//   1. the delivery is checked against the recorder's signature, or thrown away;
//   2. only NAO calls are kept: two or more people on the NAO team list among the invitees,
//      or a NAO word in the title. Anything else is dropped unread and nothing about it is kept;
//   3. duplicates are caught: the same delivery twice, the same call recorded by two people,
//      and a call that is also in the repo. A second copy joins the first ("also recorded by");
//   4. the call is read by the same harvester as the repo transcripts and shows in Transcripts;
//   5. while "hold new calls" is on, only the person who connected the recorder sees it until
//      they press "Show it to the team";
//   6. with "copy into the repo" on, a released call is written to NAO_Shared/Recorder Transcripts
//      with harvest_status: harvested, so the repo check never reads it a second time.
const crypto = require('crypto');

const RECORDERS = 'nao_board_recorders';
const CALLS     = 'nao_board_calls';
const HOOK_BASE = 'https://canopy-website-ef7a8.web.app/api/nao-board';
const REPO_DIR  = 'Recorder Transcripts';
const NAO_WORDS = /\b(NAO|NAOMS|Mariposa|Chrysalis|Genesis|patronage)\b/i;
const PROVIDERS = ['fathom', 'fireflies'];

let C = null;   // what nao-board-store hands over: admin, clip, isDate, hash8, people, keys, harvest, gh
function init(ctx) { C = ctx; }

/* ------------------------------------------------------------------- keeping keys */

function boxKey() { return crypto.createHash('sha256').update('nao-recorders:' + C.adminKey()).digest(); }
function seal(plain) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', boxKey(), iv);
  const body = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), body].map(b => b.toString('base64')).join('.');
}
function open(sealed) {
  const [iv, tag, body] = String(sealed || '').split('.').map(x => Buffer.from(x, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', boxKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y); };

/* -------------------------------------------------------------------- the recorders */

async function fathom(key, path, init) {
  const r = await fetch('https://api.fathom.ai/external/v1' + path, { ...(init || {}),
    headers: { 'X-Api-Key': key, 'Content-Type': 'application/json' } });
  if (r.status === 401) throw new Error('Fathom did not accept that key');
  if (!r.ok) throw new Error('Fathom answered ' + r.status);
  return r.status === 204 ? null : r.json();
}
async function fireflies(key, query, variables) {
  const r = await fetch('https://api.fireflies.ai/graphql', { method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: variables || {} }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error('Fireflies did not accept that key' + (j.errors ? ': ' + C.clip(j.errors[0].message, 120) : ''));
  return j.data;
}

/* Fathom signs "<webhook-id>.<webhook-timestamp>.<raw body>" with the base64 secret after whsec_. */
function fathomSigned(req, secret) {
  const id = req.get('webhook-id'), ts = req.get('webhook-timestamp'), sig = req.get('webhook-signature') || '';
  if (!id || !ts || Math.abs(Date.now() / 1000 - Number(ts)) > 600) return false;
  const want = crypto.createHmac('sha256', Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64'))
    .update(id + '.' + ts + '.' + req.rawBody.toString('utf8')).digest('base64');
  return sig.split(' ').some(s => same(s.replace(/^v\d+,/, ''), want));
}
/* Fireflies sends X-Hub-Signature: sha256=<hex HMAC of the raw body with the secret as text>. */
function firefliesSigned(req, secret) {
  const want = 'sha256=' + crypto.createHmac('sha256', String(secret)).update(req.rawBody).digest('hex');
  return same(req.get('x-hub-signature') || '', want);
}

/* Both recorders become the same shape: who was there, when, and the words. */
function fromFathom(m) {
  const invitees = (m.calendar_invitees || []).map(p => ({ name: p.name || '', email: p.email || '' }));
  if (m.recorded_by && m.recorded_by.email) invitees.push({ name: m.recorded_by.name || '', email: m.recorded_by.email });
  const start = m.recording_start_time || m.scheduled_start_time || m.created_at || '';
  return {
    extId: String(m.recording_id || m.url || ''), title: m.meeting_title || m.title || 'A call', start,
    invitees, url: m.share_url || m.url || '',
    text: (m.transcript || []).map(x => (x.speaker && x.speaker.display_name || 'Someone') + ': ' + x.text).join('\n'),
    notes: (m.default_summary && m.default_summary.markdown_formatted) || '',
  };
}
async function fromFireflies(key, id) {
  const d = await fireflies(key, 'query($id:String!){transcript(id:$id){id title date participants organizer_email ' +
    'transcript_url meeting_attendees{displayName email name} sentences{speaker_name text}}}', { id });
  const t = d && d.transcript;
  if (!t) throw new Error('Fireflies has no transcript ' + id);
  const invitees = (t.meeting_attendees || []).map(p => ({ name: p.displayName || p.name || '', email: p.email || '' }))
    .concat((t.participants || []).map(e => ({ name: '', email: e })));
  if (t.organizer_email) invitees.push({ name: '', email: t.organizer_email });
  return {
    extId: String(t.id || id), title: t.title || 'A call', start: t.date ? new Date(Number(t.date)).toISOString() : '',
    invitees, url: t.transcript_url || '',
    text: (t.sentences || []).map(x => (x.speaker_name || 'Someone') + ': ' + x.text).join('\n'), notes: '',
  };
}

/* ---------------------------------------------------------------- which calls count */

function teamOf(invitees) {
  const names = new Set();
  for (const p of invitees) { const n = C.peopleByEmail[String(p.email || '').trim().toLowerCase()]; if (n) names.add(n); }
  return [...names];
}
const words = s => new Set(String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ')
  .filter(w => w.length > 2 && !/^(the|and|with|call|meeting|for|nao|naoms)$/.test(w)));
function likeTitles(a, b) {
  const x = words(a), y = words(b); if (!x.size || !y.size) return 0;
  let n = 0; x.forEach(w => { if (y.has(w)) n++; });
  return n / Math.min(x.size, y.size);
}
const overlap = (a, b) => (a || []).filter(n => (b || []).includes(n)).length;
/* Two recordings of one call: started within twenty minutes, and the same people or title. */
function sameRecording(a, b) {
  const gap = Math.abs(Date.parse(a.start) - Date.parse(b.start));
  return gap <= 20 * 60000 && (overlap(a.people, b.people) >= 1 || likeTitles(a.title, b.title) >= 0.5);
}
/* A recorded call against a repo note (which has a date and a title but no start time):
   'same' hides the repo card, 'maybe' only says so on the card. */
function vsRepo(call, card) {
  if (!call.date || call.date !== card.date) return '';
  const t = likeTitles(call.title, card.title), p = overlap(call.people, card.participants || []);
  if (t >= 0.6 || p >= 2 && t >= 0.3) return 'same';
  if (t >= 0.3 || p >= 2) return 'maybe';
  return '';
}

/* -------------------------------------------------------------------- arriving calls */

/* A delivery from a recorder. No sign-in: the address carries the connection id and its token,
   and the body must carry the recorder's own signature. */
async function webhook(req, res, db) {
  const id = String(req.query.hook || '').replace(/[^a-z0-9]/gi, '');
  const ref = db.collection(RECORDERS).doc(id || 'none'), snap = await ref.get();
  const conn = snap.exists ? snap.data() : null;
  if (!conn || conn.deleted || !same(req.query.t || '', conn.token || '')) return res.status(404).json({ error: 'no such recorder' });
  const secret = open(conn.secretBox);
  let call;
  if (conn.provider === 'fathom') {
    if (!fathomSigned(req, secret)) return res.status(401).json({ error: 'signature' });
    call = fromFathom(req.body || {});
  } else {
    if (!firefliesSigned(req, secret)) return res.status(401).json({ error: 'signature' });
    const b = req.body || {};
    const ev = b.event || b.eventType || '';
    if (!/transcribed|transcription completed/i.test(ev)) return res.json({ ok: true, ignored: ev });
    call = await fromFireflies(open(conn.keyBox), b.meeting_id || b.meetingId);
  }
  const out = await arrive(db, ref, conn, call);
  return res.json({ ok: true, ...out });
}

async function arrive(db, connRef, conn, call) {
  const F = C.admin.firestore.FieldValue;
  const people = teamOf(call.invitees);
  if (people.length < 2 && !NAO_WORDS.test(call.title)) {
    await connRef.set({ skipped: F.increment(1) }, { merge: true });
    return { kept: false };                         // not a NAO call: nothing about it is stored
  }
  const date = /^\d{4}-\d{2}-\d{2}/.test(call.start) ? call.start.slice(0, 10) : new Date().toISOString().slice(0, 10);
  const cid = 'r' + C.hash8(conn.provider + ':' + call.extId);
  const me = { provider: conn.provider, by: conn.by, url: call.url };
  const ref = db.collection(CALLS).doc(cid);
  if ((await ref.get()).exists) return { kept: true, duplicate: 'same delivery' };   // a resend

  // The same call recorded by somebody else's recorder joins the first copy.
  const near = await db.collection(CALLS).where('date', '>=', addDays(date, -1)).where('date', '<=', addDays(date, 1)).get();
  const twin = near.docs.find(d => !d.data().deleted && sameRecording(d.data(), { start: call.start, people, title: call.title }));
  if (twin) {
    const t = twin.data(), longer = call.text.length > (t.text || '').length * 1.25;
    await twin.ref.set({ alsoFrom: F.arrayUnion(me), people: [...new Set((t.people || []).concat(people))],
      ...(longer ? { text: C.clip(call.text, 700000), needsRead: true } : {}) }, { merge: true });
    await connRef.set({ merged: F.increment(1), lastAt: new Date().toISOString() }, { merge: true });
    if (longer) await readCall(db, twin.ref);
    return { kept: true, duplicate: twin.id };
  }
  await ref.set({
    provider: conn.provider, extId: call.extId, conn: connRef.id, by: conn.by, title: C.clip(call.title, 200),
    start: call.start, date, people, url: /^https:\/\//.test(call.url) ? call.url : '', text: String(call.text).slice(0, 700000),
    held: conn.hold !== false, repoCopy: !!conn.repoCopy, alsoFrom: [], needsRead: true,
    createdAt: F.serverTimestamp(),
  });
  await connRef.set({ kept: F.increment(1), lastAt: new Date().toISOString(), lastTitle: C.clip(call.title, 120) }, { merge: true });
  await readCall(db, ref);
  return { kept: true, id: cid };
}

/* Read it with the board's harvester, then copy it to the repo if that is wanted and allowed. */
async function readCall(db, ref) {
  const c = (await ref.get()).data();
  if (!c || !c.needsRead) return;
  try {
    await C.harvest(db, { id: ref.id, sha: C.hash8(c.text), path: '', date: c.date, title: c.title,
      participants: c.people || [], text: c.text }, 'the recorder');
    await ref.set({ needsRead: false, readAt: new Date().toISOString() }, { merge: true });
  } catch (e) { console.error('recorder call read failed', ref.id, String((e && e.message) || e)); return; }
  await copyToRepo(db, ref);
}

async function copyToRepo(db, ref) {
  const c = (await ref.get()).data();
  if (!c || c.held || !c.repoCopy || c.repoPath || c.needsRead) return;
  const name = (c.date + ' ' + c.title).replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  const path = REPO_DIR + '/' + name + ' (' + c.provider + ').md';
  const md = '---\ntype: transcript\ndate: ' + c.date + '\ntitle: "' + c.title.replace(/"/g, "'") + '"\nparticipants: [' +
    (c.people || []).join(', ') + ']\nsource: ' + c.provider + '\nrecorded_by: ' + c.by + '\nrecording: ' + (c.url || '') +
    '\nharvest_status: harvested\n---\n\n' + c.text + '\n';
  try {
    await C.ghPut(path, md, 'Add the ' + c.date + ' call "' + c.title + '" from ' + c.provider + ' (NAO board)');
    await ref.set({ repoPath: path }, { merge: true });
  } catch (e) { console.error('repo copy failed', ref.id, String((e && e.message) || e)); }
}

function addDays(d, n) { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }

/* ------------------------------------------------------------------- board actions */

async function action(db, b, actor) {
  const F = C.admin.firestore.FieldValue, op = b.op || '';
  if (op === 'connect') {
    const provider = String(b.provider || '').toLowerCase(), key = String(b.apiKey || '').trim();
    if (!PROVIDERS.includes(provider)) throw new Error('Fathom or Fireflies only, for now');
    if (key.length < 10) throw new Error('paste the whole key');
    const id = 'c' + crypto.randomBytes(6).toString('hex'), token = crypto.randomBytes(18).toString('hex');
    const hook = HOOK_BASE + '?hook=' + id + '&t=' + token;
    let secret, hookId = '', account = '';
    if (provider === 'fathom') {
      await fathom(key, '/meetings');                                   // the key works
      const w = await fathom(key, '/webhooks', { method: 'POST', body: JSON.stringify({ destination_url: hook,
        triggered_for: ['my_recordings'], include_transcript: true, include_summary: true, include_action_items: true }) });
      secret = w.secret; hookId = w.id;
    } else {
      const d = await fireflies(key, '{ user { email name } }');
      account = (d && d.user && (d.user.name || d.user.email)) || '';
      secret = crypto.randomBytes(24).toString('hex');                  // pasted into Fireflies with the address
    }
    await db.collection(RECORDERS).doc(id).set({
      provider, by: actor.label, at: new Date().toISOString().slice(0, 10), token, hookId, account: C.clip(account, 80),
      keyBox: seal(key), secretBox: seal(secret), hold: b.hold !== false, repoCopy: !!b.repoCopy,
      kept: 0, skipped: 0, merged: 0, deleted: false, createdAt: F.serverTimestamp(),
    });
    return { id, ...(provider === 'fireflies' ? { hook, secret } : {}) };
  }
  const ref = db.collection(op === 'release' ? CALLS : RECORDERS).doc(String(b.id || 'none').replace(/[^a-z0-9]/gi, ''));
  const snap = await ref.get(), d = snap.exists ? snap.data() : null;
  if (!d || d.deleted) throw new Error('not found');
  if (d.by !== actor.label && actor.label !== 'Jay') throw new Error('only ' + d.by + ' can change this');
  if (op === 'release') { await ref.set({ held: false, releasedBy: actor.label }, { merge: true }); await copyToRepo(db, ref); return {}; }
  if (op === 'set') {
    const f = {};
    if (b.hold !== undefined) f.hold = !!b.hold;
    if (b.repoCopy !== undefined) f.repoCopy = !!b.repoCopy;
    await ref.set(f, { merge: true });
    return {};
  }
  if (op === 'disconnect') {
    if (d.provider === 'fathom' && d.hookId) {
      try { await fathom(open(d.keyBox), '/webhooks/' + encodeURIComponent(d.hookId), { method: 'DELETE' }); }
      catch (e) { console.error('fathom webhook delete', String(e.message || e)); }
    }
    await ref.set({ deleted: true, keyBox: F.delete(), secretBox: F.delete(), token: F.delete(),
      disconnectedBy: actor.label, disconnectedAt: new Date().toISOString().slice(0, 10) }, { merge: true });
    return {};
  }
  if (op === 'hookinfo') {                         // the Fireflies address and secret, again, for its owner
    if (d.by !== actor.label || d.provider !== 'fireflies') throw new Error('only for your own Fireflies');
    return { hook: HOOK_BASE + '?hook=' + ref.id + '&t=' + d.token, secret: open(d.secretBox) };
  }
  throw new Error('unknown recorder action');
}

/* ----------------------------------------------------------------- reading the board */

/* Connections, without a single secret, and the recorded calls as Transcripts cards. A held
   call is shown only to the person whose recorder brought it in. */
async function forBoard(db, actor, hv, repoCards) {
  const [rs, cs] = await Promise.all([db.collection(RECORDERS).limit(100).get(), db.collection(CALLS).limit(500).get()]);
  const recorders = rs.docs.filter(d => !d.data().deleted).map(d => { const x = d.data();
    return { id: d.id, provider: x.provider, by: x.by, at: x.at, account: x.account || '', hold: !!x.hold, repoCopy: !!x.repoCopy,
      kept: x.kept || 0, skipped: x.skipped || 0, merged: x.merged || 0, lastAt: x.lastAt || '', lastTitle: x.lastTitle || '',
      mine: x.by === actor.label }; });
  const hide = new Set(), cards = [];
  for (const d of cs.docs) {
    const c = d.data();
    if (c.deleted || (c.held && c.by !== actor.label)) continue;
    const h = hv[d.id];
    const base = h ? C.callCard({ id: 'r-' + d.id, title: h.title || c.title, date: c.date, people: c.people,
        categories: h.categories, summary: h.summary, decisions: h.decisions, openQuestions: h.openQuestions,
        tasks: (h.tasks || []).map(x => ({ task: x.task, owner: x.owner, due: x.due })),
        harvestedAt: h.harvestedAt, harvestedBy: 'the recorder' }, '')
      : { t: c.title, title: c.title, date: c.date, participants: c.people || [], path: '', status: 'none', harvesting: true };
    const same = [], maybe = [];
    for (const r of repoCards) {
      const v = vsRepo({ date: c.date, title: c.title, people: c.people }, r);
      if (v === 'same') { hide.add(r.id); same.push({ title: r.title, url: r.url }); }
      else if (v === 'maybe') maybe.push({ title: r.title, url: r.url });
    }
    cards.push({ ...base, id: d.id, source: c.provider, recordedBy: c.by, url: c.url, folder: '',
      held: !!c.held, alsoFrom: c.alsoFrom || [], alsoRepo: same.slice(0, 3), maybeSame: maybe.slice(0, 3),
      repoPath: c.repoPath || '' });
  }
  return { recorders, cards, hide };
}

/* For the half-hourly sweep: calls whose reading failed when they arrived. */
async function sweep(db) {
  const s = await db.collection(CALLS).where('needsRead', '==', true).limit(6).get();
  for (const d of s.docs) await readCall(db, d.ref);
  const r = await db.collection(CALLS).where('held', '==', false).where('repoCopy', '==', true).limit(50).get();
  for (const d of r.docs) if (!d.data().repoPath) await copyToRepo(db, d.ref);
}

module.exports = { init, webhook, action, forBoard, sweep, vsRepo, sameRecording, likeTitles, teamOf, fromFathom,
  fathomSigned, firefliesSigned, seal, open,
  // for the GitHub worker (worker/run.js), which asks the recorders instead of waiting for them
  arrive, readCall, fathom, fireflies, fromFireflies };
