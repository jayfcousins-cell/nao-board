/* fake-net.js - loaded with `node -r` in front of the worker, so a test run never touches the
 * network. It answers the few addresses the server code calls:
 *   - GitHub's REST API for the team repo, from a folder on disk (FAKE_SHARED);
 *   - OpenRouter, with a fixed reading of any transcript;
 *   - Groq, with fixed words for any recording.
 * Anything else is refused. Every call is written to FAKE_LOG (one line each) so a test can check
 * what was asked for. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SHARED = process.env.FAKE_SHARED;
const LOG = process.env.FAKE_LOG;
const TEAM = '/repos/treedeerheart/NAO_Shared';

const blobs = {};
const tree = [];
(function walk(dir, rel) {
  if (!SHARED) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name), r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) { walk(p, r); continue; }
    const buf = fs.readFileSync(p);
    const sha = crypto.createHash('sha1').update('blob ' + buf.length + '\0').update(buf).digest('hex');
    blobs[sha] = buf.toString('utf8');
    tree.push({ path: r, type: 'blob', sha });
  }
})(SHARED, '');

const READING = {
  title: 'A made-up call',
  summary: 'The team talked about the story and the board.',
  keyPoints: ['The story comes first'],
  decisions: ['Jay writes the story'],
  agreements: [],
  ideas: ['A Gantt view'],
  openQuestions: ['When is launch?'],
  categories: ['Storytelling'],
  tasks: [{ task: 'Write the story', owner: 'Jay', due: '2026-12-12', size: '', blockers: '', waitingOn: '' }],
};

function reply(status, body, type) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300, status,
    headers: { get: k => (String(k).toLowerCase() === 'content-type' ? type || 'application/json' : null) },
    text: async () => text, json: async () => JSON.parse(text),
  };
}

global.fetch = async (url, opts) => {
  const u = new URL(String(url));
  const method = (opts && opts.method) || 'GET';
  if (LOG) fs.appendFileSync(LOG, method + ' ' + u.host + u.pathname + '\n');
  if (u.host === 'api.github.com' && u.pathname.startsWith(TEAM)) {
    const rest = u.pathname.slice(TEAM.length);
    if (rest === '/git/trees/main') return reply(200, { sha: 'fixture-commit', tree, truncated: false });
    const b = rest.match(/^\/git\/blobs\/([0-9a-f]{40})$/);
    if (b && blobs[b[1]] !== undefined) return reply(200, blobs[b[1]], 'text/plain');
    return reply(404, { message: 'Not Found' });
  }
  if (u.host === 'openrouter.ai') {
    return reply(200, { model: 'fake/model', choices: [{ message: { content: JSON.stringify(READING) } }] });
  }
  if (u.host === 'api.groq.com') return reply(200, 'Made-up words from a recording.', 'text/plain');
  return reply(404, { message: 'fake-net: no such address' });
};
