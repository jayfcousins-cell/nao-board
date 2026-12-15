/* nao-notes.js - a searchable list of every note in NAO_Shared, for the board (Jay, 22 Nov).
 *
 * The Weave board searched a copy of the Obsidian vault made once, by hand, on 11 Sep. This
 * one is built from the repo itself and stays fresh: each note is read once (a blob never
 * changes), what was read is kept in Firestore so a cold start does not read the repo again,
 * and only new or changed notes are read after that, a few at a time.
 *
 * Per note: t title, p path, f folder, s the first words (lower case, for search),
 * k initials and acronyms (so "GIN" finds the brief that never says GIN in its title),
 * and who the note is flagged for (front matter flag_for), which feeds "Flagged for you". */

const IDX = 'nao_board_noteidx';   // 16 docs, '0'..'f', by the first character of the blob sha
const PER_RUN = 120;               // new notes read per board read; the rest follow next time
const SNIP = 320;

let H = null;                      // { gh, parseFrontmatter, admin }
const BY_SHA = new Map();          // sha -> [s, k, flagFor[]]
let LOADED = null;

function init(h) { H = h; }

function isNote(path) {
  return /\.md$/i.test(path) && !/(^|\/)\./.test(path);
}

function titleOf(path) { return path.split('/').pop().replace(/\.md$/i, ''); }

function bodyOf(md) {
  const s = String(md || '');
  if (!s.startsWith('---')) return s;
  const end = s.indexOf('\n---', 3);
  return end < 0 ? s : s.slice(end + 4);
}

/* Initials of the title, and every acronym in the title and opening lines, lower case. */
function keysOf(title, body) {
  const out = new Set();
  const words = title.split(/[^A-Za-z0-9]+/).filter(w => w.length > 1);
  if (words.length > 1) out.add(words.map(w => w[0]).join('').toLowerCase());
  (String(title + ' ' + body.slice(0, 2000)).match(/\b[A-Z][A-Z0-9]{1,6}\b/g) || [])
    .forEach(a => out.add(a.toLowerCase()));
  return [...out].slice(0, 20).join(' ');
}

function flagsOf(fm) {
  const v = fm.flag_for;
  const list = Array.isArray(v) ? v : (v ? String(v).split(/[,;]/) : []);
  return list.map(x => String(x).replace(/^\[\[|\]\]$/g, '').replace(/^@/, '').trim()).filter(Boolean).slice(0, 10);
}

function digest(path, md) {
  const fm = H.parseFrontmatter(md);
  const title = titleOf(path);
  const body = bodyOf(md).replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/[#>*_`|]/g, ' ').replace(/\s+/g, ' ').trim();
  return [(title + ' ' + body).toLowerCase().slice(0, SNIP), keysOf(title, body), flagsOf(fm)];
}

async function load() {
  if (LOADED) return LOADED;
  LOADED = (async () => {
    try {
      const snap = await H.admin.firestore().collection(IDX).get();
      snap.docs.forEach(d => {
        const e = (d.data() || {}).e || {};
        for (const sha of Object.keys(e)) BY_SHA.set(sha, e[sha]);
      });
    } catch (e) { console.error('note index load failed', String((e && e.message) || e)); }
  })();
  return LOADED;
}

async function save(shas, live) {
  const chunks = new Set(shas.map(s => s[0]));
  const db = H.admin.firestore();
  await Promise.all([...chunks].map(c => {
    const e = {};
    for (const sha of live) if (sha[0] === c && BY_SHA.has(sha)) e[sha] = BY_SHA.get(sha);
    return db.collection(IDX).doc(c).set({ e, at: new Date().toISOString() });
  }));
}

/* blobs: the repo tree's blobs. hidden: paths never listed (held calls). */
async function build(blobs, hidden) {
  await load();
  const notes = blobs.filter(b => isNote(b.path) && !(hidden && hidden.has(b.path)));
  const todo = notes.filter(b => !BY_SHA.has(b.sha)).slice(0, PER_RUN);
  const fresh = [];
  for (let i = 0; i < todo.length; i += 6) {
    await Promise.all(todo.slice(i, i + 6).map(async b => {
      try { BY_SHA.set(b.sha, digest(b.path, await H.gh('/git/blobs/' + b.sha, true))); fresh.push(b.sha); }
      catch (e) { /* tried again next time */ }
    }));
  }
  // Keep only notes still in the repo, so a changed note's old copy goes.
  if (fresh.length) {
    const live = new Set(notes.map(b => b.sha));
    for (const sha of [...BY_SHA.keys()]) if (!live.has(sha)) BY_SHA.delete(sha);
    try { await save(fresh, live); } catch (e) { console.error('note index save failed', String((e && e.message) || e)); }
  }
  const list = [], flags = [];
  for (const b of notes) {
    const d = BY_SHA.get(b.sha);
    const t = titleOf(b.path), f = b.path.split('/').slice(0, -1).join('/');
    list.push(d ? { t, p: b.path, f, s: d[0], k: d[1] } : { t, p: b.path, f, s: (t + ' ' + f).toLowerCase(), k: '' });
    if (d && d[2] && d[2].length) flags.push({ t, p: b.path, for: d[2] });
  }
  return { notes: list, flags, waiting: notes.length - notes.filter(b => BY_SHA.has(b.sha)).length };
}

module.exports = { init, build, digest, keysOf, flagsOf, isNote, _reset: () => { BY_SHA.clear(); LOADED = null; } };
