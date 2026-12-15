/* run.js - the board's server, run by GitHub every half hour (.github/workflows/worker.yml).
 *
 * The original server code (functions/agents/) runs here unchanged, with Firestore swapped for a
 * locked file in the data repo (store.js). Each run:
 *   1. picks up recorders people connected on the board, and calls they chose to show the team;
 *   2. reads treedeerheart/NAO_Shared: "0.5 Action Items.md", transcripts, every note;
 *   3. reads up to six waiting transcripts with the AI harvester (or the one "Harvest it now" asked for);
 *   4. asks each connected Fathom or Fireflies for new calls;
 *   5. writes out any recording dropped into the data repo's audio/ folder (Groq);
 *   6. writes repo.json and notes.json for the page, and the locked state, into the data repo.
 * The keys it uses (OpenRouter, Groq, the GitHub token, the worker's private key) sit in the
 * repo's locked settings. Nothing private is printed: the run log of a public repo is public. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Module = require('module');
const store = require('./store');

const DATA = path.resolve(process.env.DATA_DIR || 'data');
const SECRET = process.env.BOARD_PRIVATE_KEY || '';
const say = (...a) => process.stdout.write(a.join(' ') + '\n');
const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); } catch (e) { return dflt; } };
const writeIfChanged = (f, obj) => {
  const p = path.join(DATA, f), text = JSON.stringify(obj, null, 1) + '\n';
  if (fs.existsSync(p) && fs.readFileSync(p, 'utf8') === text) return false;
  fs.writeFileSync(p, text); return true;
};
if (!SECRET) { say('BOARD_PRIVATE_KEY is not set'); process.exit(1); }

/* The server code expects Firebase. Hand it stand-ins, and point its private files at the data repo. */
const db = store.open(store.load(path.join(DATA, 'server.locked'), SECRET));
const before = JSON.stringify(db.data);
const admin = { apps: [1], initializeApp() {}, firestore: Object.assign(() => db, { FieldValue: store.FieldValue }) };
const stubs = {
  'firebase-functions/v2/https': { onRequest: (o, f) => f },
  'firebase-functions/v2/scheduler': { onSchedule: (o, f) => f },
  'firebase-functions/params': { defineSecret: n => ({ value: () => process.env[n] || '' }) },
  'firebase-admin': admin,
  './nao-allowlist.json': { people: readJson('people.json', {}) },
  './openrouter-config': { MODELS: { 'nao-harvest': process.env.NAO_HARVEST_MODEL || 'anthropic/claude-sonnet-4.6' } },
};
const load0 = Module._load;
Module._load = function (req, parent, isMain) {
  if (stubs[req]) return stubs[req];
  if (req.startsWith('./nao-data/')) return load0.call(this, path.join(DATA, req.slice(2)), parent, isMain);
  return load0.apply(this, arguments);
};
// The server code logs as it goes; in a public run log only this file's own lines appear.
const quiet = () => {};
console.log = console.info = console.warn = console.error = quiet;

const S = require('../functions/agents/nao-board-store.js')._internals;
const REC = S.REC;

const board = readJson('board.json', {});
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
const msg = e => clip((e && e.message) || e, 160);
const hash8 = s => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 8);
const unlock = b64 => crypto.privateDecrypt({ key: SECRET, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
  Buffer.from(b64, 'base64')).toString('utf8');

async function main() {
  const tally = { harvested: 0, failed: 0, calls: 0, audio: 0 };

  // 1. Recorders and released calls, as people left them on the board.
  const recs = board.recorders || {};
  for (const id of Object.keys(recs)) {
    const r = recs[id];
    await db.collection('nao_board_recorders').doc(id).set({ provider: r.provider, by: r.by, at: r.at,
      account: clip(r.account, 80), hold: r.hold !== false, repoCopy: !!r.repoCopy, deleted: !!r.deleted }, { merge: true });
  }
  for (const id of Object.keys(board.releases || {})) {
    const c = (await db.collection('nao_board_calls').doc(id).get()).data();
    if (c && c.held) { try { await REC.action(db, { op: 'release', id }, { label: board.releases[id].by }); } catch (e) { say('release', id, msg(e)); } }
  }

  // 2. The team's repo.
  S._resetCache();
  const repo = await S.repoSnapshot(true);
  if (repo.err) say('repo:', repo.err);

  // Once: the readings the Firebase board had already made (kept in the 15 Dec copy), so those
  // transcripts are not read, and paid for, a second time.
  const seed = readJson('export-2026-12-15-intake.json', null);
  if (seed && !(db.data.meta && db.data.meta.seeded)) {
    const old = {}; seed.forEach(c => { old[c.id] = c; });
    for (const c of repo.intake || []) {
      const o = old[c.id], ref = db.collection('nao_board_harvests').doc(c.id);
      if (!o || !o.summary || !c.sha || (await ref.get()).exists) continue;
      await ref.set({ sha: c.sha, path: c.path, date: o.date || c.date || '', people: o.participants || [], title: o.title || c.title,
        summary: o.summary, keyPoints: [], decisions: o.decisions || [], openQuestions: o.open || [], agreements: o.agreements || [], ideas: o.ideas || [],
        categories: o.categories || [], tasks: (o.tasks || []).map(x => ({ task: x.t, owner: x.who || x.owner || '', due: x.end || '', size: x.size || '',
          blockers: x.blockers || '', waitingOn: x.waitingOn || '' })),
        model: 'from the Firebase board', harvestedBy: (o.harvested && o.harvested.by) || 'the harvester', harvestedAt: (o.harvested && o.harvested.at) || '' });
    }
    db.data.meta = { seeded: new Date().toISOString() };
  }

  // 3. The harvester: the transcript somebody asked for first, then whatever else is waiting.
  if (process.env.OPENROUTER_KEY) {
    let todo = await S.waitingCards(db, false);
    const want = process.env.HARVEST_ID || '';
    if (want) todo = todo.filter(c => c.id === want).concat(todo.filter(c => c.id !== want));
    for (const c of todo.slice(0, 6)) {
      try { await S.harvestCard(db, c, want === c.id ? (process.env.HARVEST_BY || 'the harvester') : 'the harvester'); tally.harvested++; }
      catch (e) { tally.failed++; say('harvest', c.id, msg(e)); }
    }
  } else say('no OPENROUTER_KEY: transcripts wait unread');

  // 4. Recorders: ask each for calls since it was last asked.
  for (const id of Object.keys(recs)) {
    const r = recs[id];
    if (r.deleted || !r.keyLocked) continue;
    const ref = db.collection('nao_board_recorders').doc(id), conn = (await ref.get()).data();
    const since = conn.polledAt || new Date(Date.parse(r.at || '2026-12-15') - 86400000).toISOString();
    const now = new Date().toISOString();
    try {
      const key = unlock(r.keyLocked);
      const calls = [];
      if (r.provider === 'fathom') {
        let cursor = '', pages = 0;
        do {
          const j = await REC.fathom(key, '/meetings?include_transcript=true&include_summary=true&created_after=' +
            encodeURIComponent(since) + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
          (j.items || []).forEach(m => calls.push(REC.fromFathom(m)));
          cursor = j.next_cursor || '';
        } while (cursor && ++pages < 5);
        if (!conn.account) { try { const me = (j => j && j.items && j.items[0] && j.items[0].recorded_by)(await REC.fathom(key, '/meetings?limit=1')); if (me) await ref.set({ account: clip(me.name || me.email, 80) }, { merge: true }); } catch (e) {} }
      } else if (r.provider === 'fireflies') {
        if (!conn.account) { const u = await REC.fireflies(key, '{ user { email name } }'); await ref.set({ account: clip(u && u.user && (u.user.name || u.user.email), 80) }, { merge: true }); }
        const d = await REC.fireflies(key, 'query($from:DateTime){transcripts(fromDate:$from, limit:25){id}}', { from: since });
        for (const t of (d && d.transcripts) || []) calls.push(await REC.fromFireflies(key, t.id));
      }
      for (const call of calls) { const out = await REC.arrive(db, ref, (await ref.get()).data(), call); if (out.kept) tally.calls++; }
      await ref.set({ polledAt: now, err: '' }, { merge: true });
    } catch (e) { await ref.set({ err: msg(e) }, { merge: true }); say('recorder', id, msg(e)); }
  }

  // 5. Recordings dropped into audio/: written out by Groq, then read like any call.
  const AUDIO = path.join(DATA, 'audio');
  if (fs.existsSync(AUDIO) && process.env.GROQ_KEY) {
    for (const f of fs.readdirSync(AUDIO).filter(f => /\.(mp3|m4a|wav|ogg|opus|webm|mp4|flac|mpeg|mpga)$/i.test(f))) {
      const buf = fs.readFileSync(path.join(AUDIO, f)), id = 'u' + hash8('audio/' + f + ':' + buf.length);
      const ref = db.collection('nao_board_calls').doc(id);
      if ((await ref.get()).exists) continue;
      if (buf.length > 25 * 1024 * 1024) { await ref.set({ deleted: true, err: 'over 25 MB' }); say('audio', id, 'over 25 MB, skipped'); continue; }
      try {
        const form = new FormData();
        form.append('file', new Blob([buf]), f);
        form.append('model', 'whisper-large-v3');
        form.append('response_format', 'text');
        const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.GROQ_KEY }, body: form });
        if (!r.ok) throw new Error('Groq answered ' + r.status);
        const text = await r.text(), base = f.replace(/\.[^.]+$/, '');
        const date = (base.match(/^(\d{4}-\d{2}-\d{2})/) || [])[1] || new Date().toISOString().slice(0, 10);
        await ref.set({ provider: 'upload', extId: f, conn: '', by: 'the team', title: clip(base.replace(/^\d{4}-\d{2}-\d{2}\s*[-–]?\s*/, '') || base, 200),
          start: date + 'T00:00:00Z', date, people: [], url: '', text: text.slice(0, 700000), held: false, repoCopy: false, alsoFrom: [], needsRead: true,
          createdAt: new Date().toISOString() });
        await REC.readCall(db, ref);
        tally.audio++;
      } catch (e) { say('audio', id, msg(e)); }
    }
  }

  // Calls whose reading failed before, and released calls still to copy into the repo.
  try { await REC.sweep(db); } catch (e) { say('sweep', msg(e)); }

  // 6. What the page reads. Built the way the server's GET built it, for nobody in particular:
  //    a held call appears only as a line its owner can release, never its title or words.
  const hv = {};
  (await db.collection('nao_board_harvests').get()).docs.forEach(d => { hv[d.id] = d.data(); });
  const calls = S.harvestedCalls();
  const repoCards = S.withHarvests((repo.intake || []).filter(c => !calls.files.has(c.path)), hv).concat(calls.cards);
  const rec = await REC.forBoard(db, { label: '\u0000' }, hv, repoCards);
  const held = (await db.collection('nao_board_calls').where('held', '==', true).get()).docs
    .filter(d => !d.data().deleted).map(d => { const c = d.data(); return { id: d.id, by: c.by, date: c.date, provider: c.provider }; });
  const errs = {};
  (await db.collection('nao_board_recorders').get()).docs.forEach(d => { if (d.data().err) errs[d.id] = d.data().err; });
  const out = {
    repoTasks: repo.tasks || [], failed: !!repo.failed,
    intake: S.sortCards(repoCards.filter(c => !rec.hide.has(c.id)).concat(rec.cards)),
    recorders: rec.recorders.map(r => Object.assign({}, r, { mine: undefined, err: errs[r.id] || '' })), held,
    repo: { commit: repo.commit || '', err: repo.err || '', truncated: !!repo.truncated, notes: (repo.notes || []).length },
    flags: repo.flags || [],
  };
  const prev = readJson('repo.json', {});
  const changed = JSON.stringify(Object.assign({}, prev, { read: undefined })) !== JSON.stringify(out);
  if (changed) { out.read = repo.read || new Date().toISOString(); writeIfChanged('repo.json', out); }
  if (repo.notes) writeIfChanged('notes.json', { notes: repo.notes, waiting: repo.notesWaiting || 0, commit: repo.commit || '' });
  if (JSON.stringify(db.data) !== before) store.save(path.join(DATA, 'server.locked'), SECRET, db.data);

  say('read', (repo.tasks || []).length, 'repo tasks,', out.intake.length, 'transcript cards,', (repo.notes || []).length, 'notes;',
    'harvested', tally.harvested, 'failed', tally.failed, '; new calls', tally.calls, '; audio', tally.audio, changed ? '; board updated' : '; nothing new');
}

main().catch(e => { say('the worker failed:', msg(e)); process.exit(1); });
