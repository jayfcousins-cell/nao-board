/* No-server mode (15 Dec 2026). The board was built to talk to one server (/api/nao-board). Here
 * that server is played by this file, inside the browser: it reads board.json from a GitHub repo,
 * applies each change the way the server did, and saves it back as a commit. No Canopy, no Weave,
 * no Google, no key belonging to Jay: each person signs in with their own GitHub token, and who
 * can see or change the board is simply who has access to the data repo. Anything the server did
 * with AI or recorders (reading calls, Fathom, Fireflies) is not here; those buttons say so.
 * Loaded in <head>, before the page's own scripts, so the page never knows the difference. */
(function () {
  var C = window.NAO_CONFIG || {};
  if (C.mode !== 'repo') return;
  var GH = 'https://api.github.com', TK = 'nao_gh_token', LB = 'nao_gh_label';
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
    if (!r.ok) throw Object.assign(new Error('GitHub said ' + r.status), { status: r.status });
    var j = await r.json(), text = j.content;
    if (!text && j.sha) { var b = await (await gh('/repos/' + C.data + '/git/blobs/' + j.sha)).json(); text = b.content; } // over 1 MB
    var d = JSON.parse(b64dec(text || '') || '{}');
    ['tasks', 'phases', 'triage', 'decisions', 'away', 'tracks'].forEach(function (k) { d[k] = d[k] || {}; });
    d.intake = d.intake || [];
    return { data: d, sha: j.sha };
  }

  var today = function () { return new Date().toISOString().slice(0, 10); };
  var same = function (x, y) { return JSON.stringify(x === undefined ? null : x) === JSON.stringify(y === undefined ? null : y); };
  var live = function (o) { var r = {}; Object.keys(o).forEach(function (k) { if (!o[k].deleted) r[k] = o[k]; }); return r; };

  /* Each change, the same rules the server kept (nao-board-store.js handle()). Returns [status, body]. */
  function apply(d, b, who) {
    var a = b.action || '', stamp = { by: who, at: today() }, id = String(b.id || (b.task && b.task.id) || '').slice(0, 60);
    if (a === 'task' || a === 'add') {
      if (!id) return [400, { error: 'id required' }];
      var f = Object.assign({}, a === 'add' ? b.task : b.fields); delete f.id;
      if (a === 'add' && !f.t) return [400, { error: 'a task needs some words' }];
      if (!Object.keys(f).length) return [400, { error: 'no valid fields' }];
      if (a === 'add') { f.added = true; f.addedBy = who; f.source = 'human'; f.createdAt = today(); }
      var have = d.tasks[id] || null, changed = {};
      if (have && have.createdAt) { delete f.createdAt; delete f.addedBy; }
      Object.keys(f).forEach(function (k) { if (have && ['added', 'source', 'createdAt', 'addedBy'].indexOf(k) >= 0) return; if (!same(f[k], (have || {})[k])) changed[k] = f[k]; });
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
        var card = d.intake.filter(function (c) { return c.id === id; })[0];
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
    if (a === 'recorder' || a === 'harvest') return [400, { error: 'This board runs without a server, so it cannot connect recorders or read calls with AI. Add calls as tasks by hand.' }];
    return [400, { error: 'unknown action' }];
  }

  async function save(b) {
    for (var i = 0; i < 4; i++) {
      var got = await load(), res = apply(got.data, b, label);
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
    if (opts && opts.method === 'POST') { var b = {}; try { b = JSON.parse(opts.body || '{}'); } catch (e) {} var s = await save(b); s[1].actor = label; return s; }
    if (part === 'insights') return [200, { synthesis: null, transcripts: [], artifacts: [], cheatsheets: null, teamTime: '', actor: label }];
    if (part === 'notes') return [200, { notes: [], waiting: 0, commit: '', actor: label }];
    if (part === 'sheet') return [404, { error: 'no such sheet' }];
    var d = (await load()).data;
    return [200, { tasks: d.tasks, phases: d.phases, triage: d.triage, decisions: live(d.decisions), away: live(d.away), tracks: live(d.tracks),
      recorders: [], intake: d.intake, repo: { commit: '', read: today(), err: '', truncated: false, notes: 0 }, flags: [], actor: label }];
  }

  var fetch0 = window.fetch.bind(window);
  window.fetch = function (input, opts) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var u; try { u = new URL(url, location.href); } catch (e) { return fetch0(input, opts); }
    if (u.origin === location.origin && /\/api\/weave-trust/.test(u.pathname)) return Promise.resolve(new Response('{}', { status: 404 }));
    if (u.origin !== location.origin || !/\/api\/nao-board$/.test(u.pathname)) return fetch0(input, opts);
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
    g.innerHTML = '<h2>Sign in with GitHub</h2>' +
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
        ls(TK, t); ls(LB, (C.people || {})[login] || login); ls('nao_board_key', 'repo');
        location.reload();
      } catch (err) { token = null; e.textContent = err.message; go.disabled = false; go.textContent = 'Open the board'; }
    };
  }
  document.addEventListener('DOMContentLoaded', function () {
    if (!token) gate();
    window.wvSignIn = gate;
  });
})();
