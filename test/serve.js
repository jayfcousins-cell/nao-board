/* serve.js - the board on your own machine, with a stand-in for GitHub, so you can look at a
 * change before it goes live. Nothing is sent anywhere.
 *
 *   node test/serve.js [port]        then open http://localhost:8765/
 *
 * The data repo is a throwaway copy, filled in by one run of the real worker against the made-up
 * test data in test/fixtures (see helpers/world.js). You are signed in as Simon. Changes you make
 * are saved into that copy and gone when the server stops.
 *
 * Used by test/page.test.js too: start({ port, data, lockKey }) returns the running server.
 * Pages get a small recorder in <head> that lists any script error in <pre id="__errs">. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { fakeGitHub } = require('./helpers/fake-github');

const SITE = path.join(__dirname, '..', 'public', 'nao', 'board');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const RECORDER = `<script>(function(){var L=[];function put(){var p=document.getElementById('__errs');
if(!p&&document.body){p=document.createElement('pre');p.id='__errs';p.hidden=true;document.body.appendChild(p);}
if(p)p.textContent=JSON.stringify(L);}
window.addEventListener('error',function(e){L.push('error: '+(e.message||e.type)+(e.filename?' @'+e.filename+':'+e.lineno:''));put();},true);
window.addEventListener('unhandledrejection',function(e){L.push('rejection: '+(e.reason&&e.reason.message||e.reason));put();});
var ce=console.error;console.error=function(){L.push('console.error: '+[].slice.call(arguments).join(' '));put();return ce.apply(console,arguments);};
document.addEventListener('DOMContentLoaded',put);})();</script>`;

function start(opts) {
  const gh = fakeGitHub(opts.data, { login: opts.login, refuse: opts.refuse });
  const signIn = opts.signedOut ? '' : `<script>try{localStorage.setItem('nao_gh_token','test-token-not-real');
localStorage.setItem('nao_gh_label',${JSON.stringify(opts.label || 'Simon')});localStorage.setItem('nao_board_key','repo');}catch(e){}</script>`;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/gh/')) {
      let body = '';
      req.on('data', d => { body += d; });
      req.on('end', () => gh.handle(req, res, u.pathname.slice(3), body));
      return;
    }
    let p = path.join(SITE, decodeURIComponent(u.pathname));
    if (!p.startsWith(SITE)) { res.statusCode = 403; return res.end(); }
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    if (!fs.existsSync(p)) { res.statusCode = 404; return res.end('not found'); }
    let body = fs.readFileSync(p);
    const ext = path.extname(p);
    res.setHeader('Content-Type', TYPES[ext] || 'application/octet-stream');
    // The real config, pointed at the stand-in GitHub and the test lock key.
    if (path.basename(p) === 'config.js') {
      body = Buffer.from(body.toString('utf8') + `\nwindow.NAO_CONFIG.api = location.origin + '/gh';` +
        (opts.lockKey ? `\nwindow.NAO_CONFIG.lockKey = ${JSON.stringify(opts.lockKey)};` : ''));
    }
    if (ext === '.html') body = Buffer.from(body.toString('utf8').replace('<head>', '<head>' + RECORDER + signIn));
    res.end(body);
  });
  return new Promise(ok => server.listen(opts.port || 0, '127.0.0.1', () => ok({ server, gh, port: server.address().port,
    url: 'http://127.0.0.1:' + server.address().port + '/', close: () => new Promise(r => server.close(r)) })));
}

module.exports = { start, SITE };

if (require.main === module) {
  const { makeWorld } = require('./helpers/world');
  const w = makeWorld();
  start({ port: +(process.argv[2] || 8765), data: w.data, lockKey: w.lockKey }).then(s => {
    console.log('The board, with made-up data, on ' + s.url.replace('127.0.0.1', 'localhost') + ' (Ctrl-C to stop)');
    process.on('SIGINT', () => { w.cleanup(); process.exit(0); });
  });
}
