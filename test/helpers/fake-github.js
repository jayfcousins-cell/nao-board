/* fake-github.js - the few GitHub REST calls the page makes (repo-mode.js), answered from a
 * folder on disk that stands in for the data repo. Mounted under /gh by test/serve.js; the page
 * is pointed at it with NAO_CONFIG.api. Writes need the right sha, as on GitHub, so two saves
 * that cross are caught the same way. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const blobSha = buf => crypto.createHash('sha1').update('blob ' + buf.length + '\0').update(buf).digest('hex');

function fakeGitHub(dataDir, opts) {
  opts = opts || {};
  const log = [];
  const send = (res, status, body, type) => {
    res.statusCode = status;
    res.setHeader('Content-Type', type || 'application/json');
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  function handle(req, res, p, body) {
    log.push(req.method + ' ' + p);
    if (opts.refuse) return send(res, 401, { message: 'Bad credentials' });   // a token GitHub no longer accepts
    if (p === '/user') return send(res, 200, { login: opts.login || 'QBFrank' });
    const m = p.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/);
    if (!m) return send(res, 404, { message: 'Not Found' });
    const rest = m[2] || '';
    if (!rest) return send(res, 200, { full_name: m[1] });
    if (/^\/actions\/workflows\/[^/]+\/dispatches$/.test(rest) && req.method === 'POST') return send(res, 204, '');
    const c = rest.match(/^\/contents\/(.+)$/);
    if (!c) return send(res, 404, { message: 'Not Found' });
    const rel = c[1].split('/').map(decodeURIComponent).join('/');
    const file = path.join(dataDir, rel);
    if (!file.startsWith(dataDir)) return send(res, 403, { message: 'no' });
    if (req.method === 'PUT') {
      const b = JSON.parse(body || '{}');
      const have = fs.existsSync(file) ? blobSha(fs.readFileSync(file)) : null;
      if (have && b.sha !== have) return send(res, 409, { message: 'sha does not match' });
      const buf = Buffer.from(b.content, 'base64');
      fs.writeFileSync(file, buf);
      return send(res, 200, { content: { sha: blobSha(buf) }, commit: { message: b.message } });
    }
    if (!fs.existsSync(file)) return send(res, 404, { message: 'Not Found' });
    const buf = fs.readFileSync(file);
    if (/raw/.test(req.headers.accept || '')) return send(res, 200, buf, /\.pdf$/.test(file) ? 'application/pdf' : 'application/octet-stream');
    return send(res, 200, { sha: blobSha(buf), content: buf.toString('base64'), encoding: 'base64' });
  }
  return { handle, log };
}

module.exports = { fakeGitHub };
