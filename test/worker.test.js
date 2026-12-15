/* worker.test.js - the half-hourly worker, run for real against made-up test data with the network
 * faked. Checks what it writes into the data repo: repo.json, notes.json and the locked state. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { makeWorld } = require('./helpers/world');
const store = require('../worker/store');

test('the worker turns the team repo into what the board reads', async (t) => {
  const w = makeWorld();
  t.after(w.cleanup);
  const repo = w.read('repo.json');

  await t.test('one task per action-list line with a bold lead', () => {
    assert.strictEqual(repo.repoTasks.length, 5);
    assert.strictEqual(new Set(repo.repoTasks.map(x => x.id)).size, 5, 'ids are unique');
    const by = Object.fromEntries(repo.repoTasks.map(x => [x.t, x]));
    assert.deepStrictEqual(by['Write the briefs'].owners, ['Tree', 'Alex']);
    assert.strictEqual(by['Set up the board'].done, true, '[x] means done');
    assert.strictEqual(by['Write the launch story'].date, '2026-12-01', 'the date comes from the session code');
    assert.ok(!/NAO_\d{4}/.test(by['Write the launch story'].m), 'session codes are taken out of the text');
    assert.deepStrictEqual(by['Book the venue'].owners, [], 'a name not on the team is not an owner');
    assert.match(by['Book the venue'].m, /Kaliya/, '...but it is kept in the detail');
  });

  await t.test('unharvested transcripts become cards, read by the harvester', () => {
    assert.strictEqual(repo.intake.length, 2, 'the harvested one is left out');
    for (const c of repo.intake) assert.strictEqual(c.summary, 'The team talked about the story and the board.');
    assert.ok(w.net().filter(l => l.startsWith('POST openrouter.ai')).length === 2);
  });

  await t.test('note search and "Flagged for you"', () => {
    const notes = w.read('notes.json');
    assert.strictEqual(notes.notes.length, 5);
    assert.strictEqual(notes.waiting, 0);
    assert.ok(notes.notes.some(n => n.t === 'Gift Index Notes' && /\bgin\b/.test(n.k)), 'acronyms are searchable');
    assert.deepStrictEqual(repo.flags, [{ t: 'Gift Index Notes', p: 'Notes/Gift Index Notes.md', for: ['Simon'] }]);
  });

  await t.test('the state is locked: readable with the key, not without', () => {
    const file = path.join(w.data, 'server.locked');
    const state = store.load(file, w.privateKey);
    assert.strictEqual(Object.keys(state.nao_board_harvests || {}).length, 2);
    assert.ok(!fs.readFileSync(file, 'utf8').includes('story'), 'no plain words on disk');
    assert.throws(() => store.load(file, 'the wrong key'));
  });

  await t.test('only the faked addresses were called, and nothing private was printed', () => {
    for (const line of w.net()) assert.match(line, /^(GET|POST|PUT) (api\.github\.com\/repos\/treedeerheart\/NAO_Shared|openrouter\.ai)\//);
    assert.ok(!w.out.includes('test-token-not-real') && !w.out.includes('test-key-not-real') && !w.out.includes('PRIVATE KEY'));
  });

  await t.test('a second run reads nothing twice and changes nothing', () => {
    const before = fs.readFileSync(path.join(w.data, 'repo.json'), 'utf8');
    const calls = w.net().length;
    const out = w.run();
    assert.match(out, /harvested 0/);
    assert.match(out, /nothing new/);
    assert.ok(!w.net().slice(calls).some(l => l.includes('openrouter')), 'no transcript is read again');
    assert.strictEqual(fs.readFileSync(path.join(w.data, 'repo.json'), 'utf8'), before);
  });
});

test('without an OpenRouter key, transcripts wait unread', (t) => {
  const w = makeWorld({ harvest: false });
  t.after(w.cleanup);
  assert.match(w.out, /no OPENROUTER_KEY/);
  const repo = w.read('repo.json');
  assert.strictEqual(repo.intake.length, 2);
  assert.ok(repo.intake.every(c => c.harvesting && !c.summary));
  assert.ok(!w.net().some(l => l.includes('openrouter')));
});
