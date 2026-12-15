/* world.js - a throwaway copy of the data repo, filled in by one run of the real worker against
 * made-up test data (test/fixtures) with the network faked (fake-net.js). Used by the worker and
 * page tests, so both start from the same board. Nothing here needs a key or the network. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const FIX = path.join(__dirname, '..', 'fixtures');

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b); else fs.copyFileSync(a, b);
  }
}

function makeWorld(opts) {
  opts = opts || {};
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nao-board-test-'));
  const data = path.join(dir, 'data');
  copyDir(path.join(FIX, 'data'), data);
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'der' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const log = path.join(dir, 'net.log');
  const env = {
    PATH: process.env.PATH,
    DATA_DIR: data,
    BOARD_PRIVATE_KEY: privateKey,
    NAO_GH_TOKEN: 'test-token-not-real',
    FAKE_SHARED: path.join(FIX, 'nao-shared'),
    FAKE_LOG: log,
  };
  if (opts.harvest !== false) env.OPENROUTER_KEY = 'test-key-not-real';
  const run = () => execFileSync(process.execPath, ['-r', path.join(__dirname, 'fake-net.js'), path.join(ROOT, 'worker', 'run.js')],
    { env, cwd: ROOT, encoding: 'utf8' });
  const out = run();
  const read = f => JSON.parse(fs.readFileSync(path.join(data, f), 'utf8'));
  return { dir, data, out, run, read, privateKey, lockKey: publicKey.toString('base64'),
    net: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

module.exports = { makeWorld, ROOT, FIX };
