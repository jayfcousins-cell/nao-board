/* page.test.js - opens the real page in headless Chrome against the stand-in GitHub (serve.js)
 * and checks what it draws. Skipped when no Chrome is found; set CHROME to its path if needed. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { makeWorld } = require('./helpers/world');
const { start } = require('./serve');

function findChrome() {
  const list = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return list.find(p => p && fs.existsSync(p));
}
const CHROME = findChrome();

/* Chrome runs alongside the stand-in server in this process, so it must not block it. */
function render(url) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nao-board-chrome-'));
  return new Promise((ok, fail) => execFile(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--user-data-dir=' + profile,
    '--virtual-time-budget=15000', '--window-size=1400,1000', '--dump-dom', url], { encoding: 'utf8', timeout: 60000, maxBuffer: 32 << 20 },
  (err, out) => { fs.rmSync(profile, { recursive: true, force: true }); err ? fail(err) : ok(out); }));
}
const errorsIn = dom => JSON.parse(((dom.match(/<pre id="__errs"[^>]*>([^<]*)<\/pre>/) || [])[1] || '[]').replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
const text = dom => dom.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the board, signed in', { skip: !CHROME && 'no Chrome found' }, async (t) => {
  const w = makeWorld();
  const s = await start({ data: w.data, lockKey: w.lockKey });
  t.after(async () => { await s.close(); w.cleanup(); });
  const dom = await render(s.url);
  const words = text(dom);

  await t.test('no script errors', () => assert.deepStrictEqual(errorsIn(dom), []));
  await t.test('signed in as Simon', () => assert.match(words, /Simon · sign out/));
  await t.test('the action-list tasks are on the board', () => {
    for (const t of ['Write the launch story', 'Write the briefs', 'Book the venue']) assert.ok(words.includes(t), t);
  });
  await t.test('tasks typed on the board are there too', () => assert.ok(words.includes('Write what this board is for, in one line')));
  await t.test('the Transcripts tab counts the two cards and the one task to check', () => assert.match(dom, /id="tritab">3</));
  await t.test('Flagged for you', () => assert.match(words, /Gift Index Notes Notes · for Simon/));
  await t.test('it read only the data repo, through the stand-in', () => {
    assert.ok(s.gh.log.some(l => l === 'GET /repos/jayfcousins-cell/nao-board-data/contents/board.json'));
    assert.ok(s.gh.log.some(l => l === 'GET /repos/jayfcousins-cell/nao-board-data/contents/repo.json'));
    assert.ok(!s.gh.log.some(l => l.startsWith('PUT')), 'opening the board saves nothing');
  });
});

test('the board, signed out, asks for a GitHub token', { skip: !CHROME && 'no Chrome found' }, async (t) => {
  const w = makeWorld({ harvest: false });
  const s = await start({ data: w.data, lockKey: w.lockKey, signedOut: true });
  t.after(async () => { await s.close(); w.cleanup(); });
  const dom = await render(s.url);
  assert.deepStrictEqual(errorsIn(dom), []);
  assert.match(text(dom), /Sign in with GitHub/);
  assert.ok(!text(dom).includes('Write the launch story'), 'no task shows before sign-in');
  assert.strictEqual(s.gh.log.length, 0, 'nothing is asked of GitHub before sign-in');
});

test('a token GitHub no longer accepts: the reason, and the sign-in again', { skip: !CHROME && 'no Chrome found' }, async (t) => {
  const w = makeWorld({ harvest: false });
  const s = await start({ data: w.data, lockKey: w.lockKey, refuse: true });
  t.after(async () => { await s.close(); w.cleanup(); });
  const dom = await render(s.url);
  const words = text(dom);
  assert.deepStrictEqual(errorsIn(dom), []);
  assert.match(words, /The board could not be opened: GitHub no longer accepts your token \(it may have expired\)/);
  assert.match(words, /Sign in with GitHub/, 'the sign-in form is offered again');
  assert.ok(!words.includes('Write the launch story'), 'no task shows');
});

test('nothing from Google, Firebase or Weave is loaded', { skip: !CHROME && 'no Chrome found' }, async (t) => {
  const w = makeWorld({ harvest: false });
  const s = await start({ data: w.data, lockKey: w.lockKey });
  t.after(async () => { await s.close(); w.cleanup(); });
  const dom = await render(s.url);
  assert.ok(!/gstatic\.com|firebase|weave-trust/i.test(dom));
});
