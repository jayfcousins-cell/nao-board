/* store.js - the little of Firestore the board's server code uses, kept in one JSON object.
 * The worker loads it from the data repo, lets the original server code run against it, and
 * saves it back. Saved locked (AES-GCM), because it holds call words and held calls that only
 * their recorder's owner should see, and the data repo is readable by the whole team. */
const crypto = require('crypto');
const fs = require('fs');

const TS = { __fv: 'ts' }, DEL = { __fv: 'del' };
const FieldValue = {
  serverTimestamp: () => TS,
  delete: () => DEL,
  increment: n => ({ __fv: 'inc', n }),
  arrayUnion: (...items) => ({ __fv: 'union', items }),
};
const clone = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function resolve(old, v) {
  if (v === TS) return new Date().toISOString();
  if (v && v.__fv === 'inc') return (Number(old) || 0) + v.n;
  if (v && v.__fv === 'union') { const a = Array.isArray(old) ? old.slice() : []; v.items.forEach(x => { if (!a.some(y => eq(x, y))) a.push(x); }); return a; }
  return clone(v);
}

function open(data) {
  data = data || {};
  const col = c => (data[c] = data[c] || {});
  function snap(ref) {
    const d = col(ref.col)[ref.id];
    return { id: ref.id, ref, exists: d !== undefined, data: () => clone(d) };
  }
  function docRef(c, id) {
    const ref = { col: c, id: String(id) };
    ref.get = async () => snap(ref);
    ref.set = async (obj, opts) => {
      const old = (opts && opts.merge && col(c)[ref.id]) || {}, out = Object.assign({}, opts && opts.merge ? old : {});
      Object.keys(obj || {}).forEach(k => { if (obj[k] === DEL) delete out[k]; else out[k] = resolve(old[k], obj[k]); });
      col(c)[ref.id] = out;
    };
    return ref;
  }
  function query(c, filters, lim) {
    return {
      doc: id => docRef(c, id),
      where: (f, op, v) => query(c, filters.concat([[f, op, v]]), lim),
      limit: n => query(c, filters, n),
      get: async () => {
        let ids = Object.keys(col(c)).filter(id => filters.every(([f, op, v]) => {
          const x = col(c)[id][f];
          return op === '==' ? eq(x, v) : op === '>=' ? x >= v : op === '<=' ? x <= v : false;
        }));
        if (lim) ids = ids.slice(0, lim);
        const docs = ids.map(id => snap(docRef(c, id)));
        return { docs, size: docs.length, empty: !docs.length };
      },
    };
  }
  return {
    data,
    collection: c => query(c, [], 0),
    runTransaction: async fn => fn({ get: r => r.get(), set: (r, o, opts) => { r.set(o, opts); } }),
  };
}

/* Locked on disk with a key made from the worker's private key, which only GitHub's locked
 * settings hold. */
const keyOf = secret => crypto.createHash('sha256').update('nao-board-state:' + secret).digest();
function load(file, secret) {
  if (!fs.existsSync(file)) return {};
  const [iv, tag, body] = fs.readFileSync(file, 'utf8').trim().split('.').map(x => Buffer.from(x, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', keyOf(secret), iv);
  d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(body), d.final()]).toString('utf8'));
}
function save(file, secret, data) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const body = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()]);
  fs.writeFileSync(file, [iv, c.getAuthTag(), body].map(b => b.toString('base64')).join('.') + '\n');
}

module.exports = { FieldValue, open, load, save };
