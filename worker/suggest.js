/* suggest.js - Claude (or any script) suggests a task. It waits in Transcripts under "Suggested
 * by Claude" until somebody on the team presses "It is a task", the rule Jay set on 23 Nov.
 *
 *   GH_TOKEN=$(gh auth token) node worker/suggest.js "Send Ruben the deck" "detail, optional" [owner]
 *
 * Writes one commit to board.json in the data repo named in public/nao/board/config.js. */
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'nao', 'board', 'config.js'), 'utf8');
const data = (src.match(/data:\s*'([^']+)'/) || [])[1], file = (src.match(/file:\s*'([^']+)'/) || [])[1] || 'board.json';
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
const [t, m, owner] = process.argv.slice(2);
if (!token || !t) { console.error('usage: GH_TOKEN=... node worker/suggest.js "task" ["detail"] [owner]'); process.exit(1); }

const api = (p, o) => fetch('https://api.github.com/repos/' + data + '/contents/' + file + (p || ''), Object.assign({}, o, {
  headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' } }));
const today = new Date().toISOString().slice(0, 10);

(async () => {
  for (let i = 0; i < 4; i++) {
    const j = await (await api('?t=' + Date.now())).json();
    const text = j.content ? Buffer.from(j.content, 'base64').toString('utf8')
      : await (await fetch(j.download_url, { headers: { Authorization: 'Bearer ' + token } })).text();
    const d = JSON.parse(text);
    const id = 'c' + Date.now().toString(36);
    d.tasks[id] = { id, t: String(t).slice(0, 300), m: String(m || '').slice(0, 4000), owner: owner || 'unassigned', owners: owner ? [owner] : [],
      kind: 'needed', start: today, end: '', notes: [], added: true, addedBy: 'Claude', source: 'claude', triage: true, proposed: true,
      createdAt: today, by: 'Claude', at: today };
    const r = await api('', { method: 'PUT', body: JSON.stringify({ message: 'Claude: suggest ' + id,
      content: Buffer.from(JSON.stringify(d, null, 1)).toString('base64'), sha: j.sha }) });
    if (r.ok) { console.log('suggested', id); return; }
    if (r.status !== 409 && r.status !== 422) { console.error('GitHub said', r.status); process.exit(1); }
  }
  console.error('the board kept changing; try again'); process.exit(1);
})();
