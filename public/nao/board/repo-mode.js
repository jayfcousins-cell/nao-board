/* GitHub mode (15 Dec 2026). The board was built to talk to one server (/api/nao-board). Here
 * that server is played by this file, inside the browser, and by a worker GitHub runs every half
 * hour (worker/run.js):
 *   - board.json in the data repo holds what people changed. This file applies each change the
 *     way the server did and saves it back as a commit, so the commits are the board's history.
 *   - repo.json, notes.json and nao-data/ are written by the worker: the action list and
 *     transcripts from NAO_Shared, the AI readings, recorded calls, the note index.
 *   - "Harvest it now" and a newly connected recorder start the worker at once.
 * Each person signs in with their own GitHub token; who can see or change the board is who has
 * access to the data repo. Loaded in <head>, before the page's own scripts, so the page never
 * knows the difference. */
(function () {
  var C = window.NAO_CONFIG || {};
  // C.api is set only by the local preview and the tests (test/serve.js), to a stand-in for GitHub.
  var GH = C.api || 'https://api.github.com', TK = 'nao_gh_token', LB = 'nao_gh_label';
  var ls = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } };
  // Signed out through the page's own button (it removes its key): forget the token too.
  if (!ls('nao_board_key')) { ls(TK, null); ls(LB, null); }
  var token = ls(TK), label = ls(LB) || '';
  window.NAO_REPO = { label: label, signedIn: !!token };

  function gh(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ Authorization: 'token ' + token, Accept: 'application/vnd.github+json' }, opts.headers || {});
    return fetch0(GH + path, opts);
  }
  function b64enc(s) { var b = new TextEncoder().encode(s), out = ''; for (var i = 0; i < b.length; i += 0x8000) out += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(out); }
  function b64dec(s) { var bin = atob(String(s).replace(/\s/g, '')); var u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new TextDecoder().decode(u); }
  var FILE = '/repos/' + C.data + '/contents/' + encodeURIComponent(C.file || 'board.json');
  async function load() {
    var r = await gh(FILE + '?t=' + Date.now());
    if (r.status === 404) throw Object.assign(new Error('Cannot find ' + (C.file || 'board.json') + ' in ' + C.data + ', or your GitHub sign-in cannot see it.'), { status: 404 });
    if (r.status === 401) throw Object.assign(new Error('GitHub no longer accepts your token (it may have expired). Make a new one below.'), { status: 401 });
    if (!r.ok) throw Object.assign(new Error('GitHub said ' + r.status), { status: r.status });
    var j = await r.json(), text = j.content;
    if (!text && j.sha) { var b = await (await gh('/repos/' + C.data + '/git/blobs/' + j.sha)).json(); text = b.content; } // over 1 MB
    var d = JSON.parse(b64dec(text || '') || '{}');
    ['tasks', 'phases', 'triage', 'decisions', 'away', 'tracks'].forEach(function (k) { d[k] = d[k] || {}; });
    d.intake = d.intake || [];
    return { data: d, sha: j.sha };
  }

  /* What the worker wrote. Read raw (files over 1 MB come back too), kept a minute. */
  function raw(p) {
    return gh('/repos/' + C.data + '/contents/' + p.split('/').map(encodeURIComponent).join('/') + '?t=' + Date.now(),
      { headers: { Accept: 'application/vnd.github.raw+json' } });
  }
  async function rawJson(p, dflt) { var r = await raw(p); if (!r.ok) return dflt; try { return await r.json(); } catch (e) { return dflt; } }
  var R = null, Rat = 0;
  async function loadRepo(fresh) {
    if (!fresh && R && Date.now() - Rat < 60000) return R;
    var j = await rawJson('repo.json', null);
    R = j || { missing: true, repoTasks: [], intake: [], recorders: [], held: [], repo: { commit: '', err: 'the worker has not run yet', truncated: false, notes: 0 }, flags: [] };
    Rat = Date.now();
    return R;
  }
  /* The server's mergeBoard: a task from the action list, with what the board said about it on
   * top. A line ticked [x] in the list stays done. Board edits for a line no longer in the list
   * are left out (it moved or was reworded). */
  var TF = ['done', 't', 'm', 'chip', 'kind', 'track', 'owner', 'owners', 'lane', 'start', 'end', 'est', 'estBy', 'after', 'notes',
    'unscheduled', 'checkedBy', 'checkedOn', 'triage', 'pri', 'priBy', 'priOn', 'talk', 'doing', 'doingOn', 'proposed'];
  var REPO_ID = /^r[0-9a-f]{8}(-\d+)?$/;
  function merge(Rp, docs) {
    var tasks = {}, ids = {};
    (Rp.repoTasks || []).forEach(function (r) {
      ids[r.id] = 1;
      var f = docs[r.id], t = Object.assign({}, r, { by: '', at: '' });
      if (f) { TF.forEach(function (k) { if (f[k] !== undefined) t[k] = f[k]; }); if (f.deleted) t.deleted = true; t.by = f.by || ''; t.at = f.at || ''; if (r.done) t.done = true; }
      tasks[r.id] = t;
    });
    Object.keys(docs).forEach(function (id) {
      if (ids[id]) return;
      var f = docs[id];
      if (REPO_ID.test(id) && !Rp.failed && !Rp.missing) return;
      if (!f.t && !f.deleted) return;
      tasks[id] = f;
    });
    return tasks;
  }
  /* Start the worker now (needs write access to the code repo; without it, the half-hourly run does it). */
  async function poke(inputs) {
    var r = await gh('/repos/' + C.code + '/actions/workflows/' + C.worker + '/dispatches', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: 'main', inputs: inputs || {} }) });
    return r.ok;
  }
  async function repoSha() { var r = await gh('/repos/' + C.data + '/contents/repo.json?t=' + Date.now()); return r.ok ? (await r.json()).sha : ''; }
  async function waitForWorker(sha0, mins) {
    for (var i = 0; i < mins * 6; i++) {
      await new Promise(function (ok) { setTimeout(ok, 10000); });
      if ((await repoSha()) !== sha0) { await loadRepo(true); return true; }
    }
    return false;
  }
  /* A recorder key, locked in this browser with the worker's public key. Only the worker opens it. */
  async function lock(text) {
    var der = Uint8Array.from(atob(C.lockKey), function (c) { return c.charCodeAt(0); });
    var k = await crypto.subtle.importKey('spki', der, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
    var out = new Uint8Array(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, k, new TextEncoder().encode(text))), s = '';
    for (var i = 0; i < out.length; i++) s += String.fromCharCode(out[i]);
    return btoa(s);
  }

  var today = function () { return new Date().toISOString().slice(0, 10); };
  var same = function (x, y) { return JSON.stringify(x === undefined ? null : x) === JSON.stringify(y === undefined ? null : y); };
  var live = function (o) { var r = {}; Object.keys(o).forEach(function (k) { if (!o[k].deleted) r[k] = o[k]; }); return r; };

  /* Each change, the same rules the server kept (nao-board-store.js handle()). Returns [status, body]. */
  function apply(d, b, who, Rp) {
    d.recorders = d.recorders || {}; d.releases = d.releases || {};
    var a = b.action || '', stamp = { by: who, at: today() }, id = String(b.id || (b.task && b.task.id) || '').slice(0, 60);
    if (a === 'task' || a === 'add') {
      if (!id) return [400, { error: 'id required' }];
      var f = Object.assign({}, a === 'add' ? b.task : b.fields); delete f.id;
      if (a === 'add' && !f.t) return [400, { error: 'a task needs some words' }];
      if (!Object.keys(f).length) return [400, { error: 'no valid fields' }];
      if (a === 'add') { f.added = true; f.addedBy = who; f.source = 'human'; f.createdAt = today(); }
      var have = d.tasks[id] || null, changed = {}, base = have || {};
      // A line from the action list: compare with the line plus what the board already said about it.
      if (REPO_ID.test(id)) base = Object.assign({}, (Rp.repoTasks || []).filter(function (x) { return x.id === id; })[0] || {}, have || {});
      if (have && have.createdAt) { delete f.createdAt; delete f.addedBy; }
      Object.keys(f).forEach(function (k) { if (have && ['added', 'source', 'createdAt', 'addedBy'].indexOf(k) >= 0) return; if (!same(f[k], base[k])) changed[k] = f[k]; });
      if (!Object.keys(changed).length && (have || a === 'task')) return [200, { ok: true, unchanged: true, task: have || { id: id } }];
      if (!have && a === 'add') changed = f;
      d.tasks[id] = Object.assign({ id: id }, have || {}, changed, stamp);
      return [200, { ok: true, task: d.tasks[id] }];
    }
    if (a === 'say') {
      var text = String(b.text || '').trim().slice(0, 1000);
      if (!id || !text) return [400, { error: 'a note needs a task and some words' }];
      var t = d.tasks[id] = d.tasks[id] || { id: id };
      t.talk = (t.talk || []).concat([{ by: who, on: today(), text: text, n: Date.now() }]);
      return [200, { ok: true, task: t }];
    }
    if (a === 'resay' || a === 'unsay') {
      var n = Number(b.n), tx = String(b.text || '').trim().slice(0, 1000), tt = d.tasks[id] || {}, talk = tt.talk || [];
      var mine = talk.filter(function (x) { return x && x.n === n; })[0];
      if (!mine) return [403, { error: 'that note is gone' }];
      if (mine.by !== who) return [403, { error: 'only ' + mine.by + ' can change that note' }];
      if (a === 'resay' && !tx) return [400, { error: 'a note needs some words' }];
      tt.talk = a === 'unsay' ? talk.filter(function (x) { return x.n !== n; }) : talk.map(function (x) { return x.n === n ? Object.assign({}, x, { text: tx, edited: today() }) : x; });
      return [200, { ok: true, task: tt }];
    }
    if (a === 'delete') { if (!id) return [400, { error: 'id required' }]; d.tasks[id] = Object.assign({ id: id }, d.tasks[id], { deleted: true }, stamp); return [200, { ok: true }]; }
    if (a === 'phase') { if (!id) return [400, { error: 'id required' }]; d.phases[id] = Object.assign({ id: id }, d.phases[id], b.fields || {}, stamp); return [200, { ok: true, phase: d.phases[id] }]; }
    if (a === 'decision') {
      var did = id.replace(/[^a-z0-9-]/gi, ''), df = b.fields || {};
      if (!did) return [400, { error: 'id required' }];
      if (!d.decisions[did] && !df.q) return [400, { error: 'a decision needs a question' }];
      d.decisions[did] = Object.assign({ id: did, addedBy: who }, d.decisions[did], df, stamp);
      return [200, { ok: true, decision: d.decisions[did] }];
    }
    if (a === 'away') {
      var af = b.fields || {};
      d.away[id] = Object.assign({ id: id }, af.deleted ? { deleted: true } : { until: af.until || '', note: String(af.note || '').slice(0, 120), deleted: false }, stamp);
      return [200, { ok: true }];
    }
    if (a === 'triage') {
      var v = String(b.verdict || '').toLowerCase();
      if (!id) return [400, { error: 'id required' }];
      if (v === 'clear') { delete d.triage[id]; return [200, { ok: true, cleared: true }]; }
      if (['keep', 'drop', 'evidence'].indexOf(v) < 0) return [400, { error: 'verdict must be keep|drop|evidence|clear' }];
      d.triage[id] = Object.assign({ id: id, verdict: v, note: String(b.note || '').slice(0, 400) }, stamp);
      var tk = d.tasks[id] = d.tasks[id] || { id: id };
      if (v === 'keep') {
        Object.assign(tk, { triage: false, proposed: false, deleted: false, checkedBy: who, checkedOn: today() }, stamp);
        var card = (Rp.intake || []).concat(d.intake || []).filter(function (c) { return c.id === id; })[0];
        if (!tk.t && card) Object.assign(tk, { t: 'Harvest the transcript: ' + card.title, m: [card.date, (card.participants || []).join(', '), card.folder].filter(Boolean).join(' · '),
          url: card.url, kind: 'needed', chip: 'to harvest', source: 'transcript', owner: 'unassigned', owners: [], start: today(), end: '', notes: [], tools: [], added: true, addedBy: who, createdAt: today() });
      } else if (v === 'drop') Object.assign(tk, { deleted: true, triage: false }, stamp);
      else Object.assign(tk, { triage: true, deleted: false }, stamp);
      return [200, { ok: true, decision: d.triage[id] }];
    }
    if (a === 'track') {
      var kid = id.replace(/[^a-z0-9-]/gi, ''), kf = b.fields || {};
      if (!kid || kf.name === '') return [400, { error: 'a category needs a name' }];
      d.tracks[kid] = Object.assign({ id: kid }, d.tracks[kid], kf, stamp);
      return [200, { ok: true }];
    }
    /* Recorders: the key arrives here already locked (see serve). No delivery address: the worker
     * asks each recorder for new calls every half hour. */
    if (a === 'recorder') {
      var op = b.op || '', rid = String(b.id || '').replace(/[^a-z0-9]/gi, '');
      if (op === 'connect') {
        rid = 'c' + Date.now().toString(36);
        d.recorders[rid] = { provider: b.provider, by: who, at: today(), keyLocked: b.keyLocked, hold: b.hold !== false, repoCopy: !!b.repoCopy, deleted: false };
        return [200, { ok: true, id: rid }];
      }
      if (op === 'hookinfo') return [400, { error: 'No address to paste any more: the board asks your recorder for new calls every half hour.' }];
      if (op === 'release') {
        var hc = (Rp.held || []).filter(function (x) { return x.id === rid; })[0];
        if (!hc) return [404, { error: 'not found' }];
        if (hc.by !== who && who !== 'Jay') return [403, { error: 'only ' + hc.by + ' can change this' }];
        d.releases[rid] = { by: hc.by, at: today() };
        return [200, { ok: true }];
      }
      var rc = d.recorders[rid];
      if (!rc || rc.deleted) return [404, { error: 'not found' }];
      if (rc.by !== who && who !== 'Jay') return [403, { error: 'only ' + rc.by + ' can change this' }];
      if (op === 'set') { if (b.hold !== undefined) rc.hold = !!b.hold; if (b.repoCopy !== undefined) rc.repoCopy = !!b.repoCopy; return [200, { ok: true }]; }
      if (op === 'disconnect') { delete rc.keyLocked; Object.assign(rc, { deleted: true, disconnectedBy: who, disconnectedAt: today() }); return [200, { ok: true }]; }
      return [400, { error: 'unknown recorder action' }];
    }
    return [400, { error: 'unknown action' }];
  }

  async function save(b) {
    var Rp = await loadRepo(false);
    for (var i = 0; i < 4; i++) {
      var got = await load(), res = apply(got.data, b, label, Rp);
      if (res[0] >= 400 || res[1].unchanged) return res;
      var r = await gh(FILE, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        message: label + ': ' + (b.action || 'change') + (b.id ? ' ' + b.id : ''), content: b64enc(JSON.stringify(got.data, null, 1)), sha: got.sha }) });
      if (r.ok) return res;
      if (r.status !== 409 && r.status !== 422) return [r.status === 403 || r.status === 404 ? 403 : 502, { error: r.status === 403 || r.status === 404 ? 'Your GitHub sign-in can read this board but not change it.' : 'GitHub said ' + r.status }];
      // Someone else saved first: read theirs and apply this change on top of it.
    }
    return [409, { error: 'The board kept changing under you. Try again.' }];
  }

  async function serve(u, opts) {
    if (!token) return [403, { error: 'sign in with GitHub' }];
    var part = u.searchParams.get('part');
    if (opts && opts.method === 'POST') {
      var b = {}; try { b = JSON.parse(opts.body || '{}'); } catch (e) {}
      if (b.action === 'harvest') {
        // "Harvest it now": start the worker on this transcript and wait for its reading.
        var sha0 = await repoSha();
        if (!(await poke({ harvest: String(b.id || '').slice(0, 40), by: label }))) return [200, { ok: true, queued: true, actor: label }];
        await waitForWorker(sha0, 4);
        return [200, { ok: true, actor: label }];
      }
      if (b.action === 'recorder' && b.op === 'connect') {
        var key = String(b.apiKey || '').trim();
        if (['fathom', 'fireflies'].indexOf(String(b.provider || '').toLowerCase()) < 0) return [400, { error: 'Fathom or Fireflies only, for now' }];
        if (key.length < 10) return [400, { error: 'paste the whole key' }];
        b = { action: 'recorder', op: 'connect', provider: String(b.provider).toLowerCase(), hold: b.hold, repoCopy: b.repoCopy, keyLocked: await lock(key) };
      }
      var s = await save(b); s[1].actor = label;
      if (s[0] === 200 && b.action === 'recorder' && (b.op === 'connect' || b.op === 'release')) poke({}).catch(function () {});
      return s;
    }
    if (part === 'insights') {
      var got = await Promise.all(['transcripts', 'artifacts', 'cheatsheets', 'team-time'].map(function (f) { return rawJson('nao-data/' + f + '.json', null); }));
      var t = got[0] || {}, held = t.held || [];
      return [200, { synthesis: t.synthesis || null, generated: t.generated || '', commit: t.repoCommit || '',
        transcripts: (t.transcripts || []).filter(function (x) { return held.indexOf(x.id) < 0; }),
        artifacts: (got[1] || {}).artifacts || [], cheatsheets: got[2], teamTime: (got[3] || {}).url || '', actor: label }];
    }
    if (part === 'notes') { var n = await rawJson('notes.json', {}); return [200, { notes: n.notes || [], waiting: n.waiting || 0, commit: n.commit || '', actor: label }]; }
    var both = await Promise.all([load(), loadRepo(u.searchParams.get('fresh') === '1')]), d = both[0].data, Rp = both[1];
    // Connections, and held calls as a line only their owner sees (the worker keeps their words locked).
    var recs = (Rp.recorders || []).map(function (r) { return Object.assign({}, r, { mine: r.by === label }); });
    Object.keys(d.recorders || {}).forEach(function (id) {   // connected since the worker last ran
      var r = d.recorders[id];
      if (!r.deleted && !recs.some(function (x) { return x.id === id; }))
        recs.push({ id: id, provider: r.provider, by: r.by, at: r.at, account: '', hold: r.hold !== false, repoCopy: !!r.repoCopy, kept: 0, skipped: 0, merged: 0, lastAt: '', lastTitle: 'waiting for the first check', mine: r.by === label });
    });
    recs = recs.filter(function (r) { var x = (d.recorders || {})[r.id]; return !(x && x.deleted); });
    var mineHeld = (Rp.held || []).filter(function (h) { return h.by === label && !(d.releases || {})[h.id]; }).map(function (h) {
      return { id: h.id, t: 'A call from your ' + h.provider + (h.date ? ' on ' + h.date : '') + ', held for you', title: 'A call held for you (open it in ' + h.provider + ')',
        date: h.date, participants: [], path: '', folder: '', status: 'none', source: h.provider, recordedBy: h.by, held: true, alsoFrom: [], alsoRepo: [], maybeSame: [] };
    });
    return [200, { tasks: merge(Rp, d.tasks), phases: d.phases, triage: d.triage, decisions: live(d.decisions), away: live(d.away), tracks: live(d.tracks),
      recorders: recs, intake: (Rp.missing ? d.intake : Rp.intake).concat(mineHeld), repo: Object.assign({ read: Rp.read || '' }, Rp.repo), flags: Rp.flags || [], actor: label }];
  }
  /* A cheat sheet PDF, from the data repo, past the same sign-in. */
  async function sheet(u) {
    var f = u.searchParams.get('file') || '', list = (((await rawJson('nao-data/cheatsheets.json', {})) || {}).sheets || []).map(function (x) { return x.file; });
    if (!token || list.indexOf(f) < 0) return new Response('{"error":"no such sheet"}', { status: 404 });
    var r = await raw('nao-data/cheatsheets/' + f);
    if (!r.ok) return new Response('{"error":"no such sheet"}', { status: 404 });
    return new Response(await r.blob(), { status: 200, headers: { 'Content-Type': 'application/pdf' } });
  }

  var fetch0 = window.fetch.bind(window);
  window.fetch = function (input, opts) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var u; try { u = new URL(url, location.href); } catch (e) { return fetch0(input, opts); }
    if (u.origin !== location.origin || !/\/api\/nao-board$/.test(u.pathname)) return fetch0(input, opts);
    if (u.searchParams.get('part') === 'sheet') return sheet(u).catch(function () { return new Response('{}', { status: 502 }); });
    return serve(u, opts).catch(function (e) { return [e.status === 404 ? 404 : 502, { error: e.message }]; }).then(function (s) {
      return new Response(JSON.stringify(s[1]), { status: s[0], headers: { 'Content-Type': 'application/json' } });
    });
  };

  /* Signing in: a GitHub token, kept only in this browser. A classic token with "repo" ticked is
   * the one kind that reaches a repo someone else owns and shared with you. */
  function gate() {
    var g = document.getElementById('gate');
    if (!g) return;
    var make = 'https://github.com/settings/tokens/new?scopes=repo&description=' + encodeURIComponent('NAO board');
    g.innerHTML = '<h2>Sign in with GitHub</h2><p id="gatemsg"></p>' +
      '<p>This board keeps its tasks in <b>' + C.data + '</b>. Anyone GitHub lets into that repo can use it.</p>' +
      '<p>1. <a href="' + make + '" target="_blank" rel="noopener">Make a GitHub token</a> (leave "repo" ticked, pick an expiry, press Generate).<br>2. Paste it here.</p>' +
      '<p><input id="gh-tok" class="wvin" type="password" autocomplete="off" spellcheck="false" placeholder="ghp_..." style="width:100%"></p>' +
      '<p><button type="button" class="go" id="gh-go">Open the board</button> <span id="gh-e" class="wvnote"></span></p>' +
      '<p class="wvnote">The token stays in this browser only. Signing out forgets it.</p>';
    var go = document.getElementById('gh-go'), e = document.getElementById('gh-e');
    go.onclick = async function () {
      var t = document.getElementById('gh-tok').value.trim();
      if (!t) return;
      go.disabled = true; go.textContent = 'Checking...'; e.textContent = '';
      try {
        token = t;
        var me = await gh('/user'); if (!me.ok) throw new Error('GitHub did not accept that token.');
        var login = (await me.json()).login;
        var rp = await gh('/repos/' + C.data); if (!rp.ok) throw new Error(login + ' cannot see ' + C.data + ' yet. Ask its owner to invite you.');
        await load();
        var names = {}; Object.keys(C.people || {}).forEach(function (k) { names[k.toLowerCase()] = C.people[k]; });
        ls(TK, t); ls(LB, names[login.toLowerCase()] || login); ls('nao_board_key', 'repo');
        location.reload();
      } catch (err) { token = null; e.textContent = err.message; go.disabled = false; go.textContent = 'Open the board'; }
    };
  }
  document.addEventListener('DOMContentLoaded', function () {
    if (!token) gate();
    window.wvSignIn = gate;
  });
})();
