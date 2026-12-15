// Local server for the headless render test. Serves ../public and answers /api/nao-board with
// test/fixture-board.json, but only for ?key=local-test-key (the same shape the real function
// gives Jay's admin key). Every other caller gets the real refusal. HTML responses get a small
// recorder injected so console errors land in the DOM that --dump-dom prints. The file on disk
// is never changed.
//   node test/serve.js [port]
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', 'public');
const PORT = +(process.argv[2] || 8765);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const RECORDER = `<script>(function(){var L=[];function put(){var p=document.getElementById('__errs');
if(!p&&document.body){p=document.createElement('pre');p.id='__errs';p.hidden=true;document.body.appendChild(p);}
if(p)p.textContent=JSON.stringify(L);}
window.addEventListener('error',function(e){L.push('error: '+(e.message||e.type)+(e.filename?' @'+e.filename+':'+e.lineno:''));put();},true);
window.addEventListener('unhandledrejection',function(e){L.push('rejection: '+(e.reason&&e.reason.message||e.reason));put();});
var ce=console.error;console.error=function(){L.push('console.error: '+[].slice.call(arguments).join(' '));put();return ce.apply(console,arguments);};
document.addEventListener('DOMContentLoaded',put);})();</script>`;
const calls = [];
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/api/nao-board') {
    calls.push(req.method + ' ' + (u.searchParams.get('key') ? 'key' : (req.headers.authorization ? 'bearer' : 'none')));
    res.setHeader('Content-Type', 'application/json');
    if (u.searchParams.get('key') === 'local-test-key') {
      return res.end(fs.readFileSync(process.env.BOARD || path.join(__dirname, '..', 'board.example.json')));
    }
    res.statusCode = 403;
    return res.end(JSON.stringify({ error: 'sign in with an account on the NAO team list' }));
  }
  // The preview plays the old server, so config.js is answered in server mode here.
  if (u.pathname.endsWith('/config.js')) { res.setHeader('Content-Type', 'text/javascript'); return res.end("window.NAO_CONFIG={mode:'server'};"); }
  if (u.pathname === '/__calls') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify(calls)); }
  let p = path.join(ROOT, decodeURIComponent(u.pathname));
  if (!p.startsWith(ROOT)) { res.statusCode = 403; return res.end(); }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!fs.existsSync(p)) { res.statusCode = 404; return res.end('not found'); }
  let body = fs.readFileSync(p);
  const ext = path.extname(p);
  res.setHeader('Content-Type', TYPES[ext] || 'application/octet-stream');
  if (ext === '.html') body = Buffer.from(body.toString('utf8').replace('<head>', '<head>' + RECORDER));
  res.end(body);
}).listen(PORT, () => console.log('serving ' + ROOT + ' on http://localhost:' + PORT));
