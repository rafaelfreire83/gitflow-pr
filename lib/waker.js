'use strict';

// After "stop" on the page, this small process takes over the port so the
// page can offer a "start again" button. It starts gpr ui again when asked,
// and exits by itself once the page is gone.
//
//   node waker.js <port> <json array of the gpr ui arguments>

const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const port = Number(process.argv[2]) || 4517;
let args = [];
try { args = JSON.parse(process.argv[3] || '[]'); } catch (e) { args = []; }

const GRACE = Number(process.env.GITFLOW_PR_AUTOSTOP_MS) || 60000;
let lastSeen = Date.now();
let pinged = false;

function restart() {
  const gpr = path.join(__dirname, '..', 'bin', 'gpr.js');
  const rest = args.filter((a) => a !== '--no-open');
  const child = spawn(process.execPath, [gpr, 'ui', '--no-open', ...rest], {
    detached: true, stdio: 'ignore', windowsHide: true,
  });
  child.unref();
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/api/ping') {
    lastSeen = Date.now(); pinged = true;
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    res.end('stopped');
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/quit') {
    // A new gpr ui wants the port.
    if (req.headers['x-gpr'] !== '1') { res.writeHead(403); res.end('Forbidden'); return; }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('bye');
    server.close(() => process.exit(0));
    if (server.closeAllConnections) server.closeAllConnections();
    return;
  }
  if (req.method === 'POST' && url.pathname === '/api/restart') {
    if (req.headers['x-gpr'] !== '1') { res.writeHead(403); res.end('Forbidden'); return; }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('restarting');
    server.close(() => { restart(); process.exit(0); });
    if (server.closeAllConnections) server.closeAllConnections();
    return;
  }
  // Any other request: send the browser back to the page, which shows the stopped screen.
  res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end('gitflow-pr stopped');
});

// The old server may still hold the port for a moment.
let tries = 0;
function listen() {
  server.listen(port, '127.0.0.1');
}
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && tries++ < 40) { setTimeout(listen, 250); return; }
  process.exit(0);
});
listen();

setInterval(() => {
  const idle = Date.now() - lastSeen;
  if ((pinged && idle > GRACE) || (!pinged && idle > GRACE * 3)) process.exit(0);
}, 5000).unref();
