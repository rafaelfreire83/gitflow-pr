'use strict';

const http = require('http');
const { URL } = require('url');
const u = require('./util');
const check = require('./check');

const HELP = `Usage: gpr ui [options]

Opens a search page in your browser, served only on this computer (127.0.0.1).
Type one or more issue keys or branch names and press Enter to see the same
report as "gpr check". Stop it with Ctrl+C.

Options:
  --port <n>            port to use               (default: 4517, or the next free one)
  --path <folder>       folder with your clones   (env GITFLOW_PR_PATH, default: current folder)
  --develop <branch>    integration branch        (env GITFLOW_PR_DEVELOP, default: develop)
  --prefixes <list>     branch prefixes           (env GITFLOW_PR_PREFIXES, default: feature,bugfix,fix,hotfix)
  --parallel <n>        repositories at once      (default: 8)
  --no-open             do not open the browser
  -h, --help            show this help`;

function page(base, repoCount, develop) {
  const e = u.escapeHtml;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>gpr</title>
<style>${check.CSS}
.bar { display: flex; gap: 8px; margin: 8px 0 6px; }
.bar input { flex: 1; font: inherit; font-size: 16px; padding: 10px 12px; border: 1px solid #c1c7d0; border-radius: 6px; background: #fff; color: #172b4d; }
.bar input:focus { outline: 2px solid #4c9aff; border-color: #4c9aff; }
.bar button { font: inherit; font-size: 15px; padding: 10px 18px; border: 0; border-radius: 6px; background: #0052cc; color: #fff; cursor: pointer; }
.bar button:disabled { background: #97a0af; cursor: default; }
.hint { color: #6b778c; font-size: 13px; margin-bottom: 18px; }
.recent { display: flex; flex-wrap: wrap; gap: 6px; margin: -8px 0 18px; }
.recent button { font: inherit; font-size: 12px; padding: 2px 10px; border: 1px solid #dfe1e6; border-radius: 12px; background: #fff; color: #42526e; cursor: pointer; }
.status { color: #6b778c; font-size: 14px; margin: 12px 0; }
.error { color: #bf2600; }
#results h1 { margin-top: 28px; }
</style>
</head>
<body>
<h1 style="margin-top:0">gpr</h1>
<div class="meta">${repoCount} repositories in <span class="mono">${e(base)}</span> · compared with <strong>${e(develop)}</strong></div>
<form class="bar" id="f">
  <input id="q" autocomplete="off" autofocus placeholder="ABC-123  feat/push-notification  ABC-124">
  <button id="go" type="submit">Search</button>
</form>
<div class="hint">Issue keys or branch names, separated by spaces or commas.</div>
<div class="recent" id="recent"></div>
<div class="status" id="status"></div>
<div id="results"></div>
<script>
(function () {
  var form = document.getElementById('f');
  var input = document.getElementById('q');
  var button = document.getElementById('go');
  var status = document.getElementById('status');
  var results = document.getElementById('results');
  var recentBox = document.getElementById('recent');
  var KEY = 'gpr-recent';

  function loadRecent() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; }
  }
  function saveRecent(q) {
    var list = loadRecent().filter(function (x) { return x !== q; });
    list.unshift(q);
    try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 8))); } catch (e) { /* ignore */ }
    drawRecent();
  }
  function drawRecent() {
    recentBox.innerHTML = '';
    loadRecent().forEach(function (q) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = q;
      b.onclick = function () { input.value = q; run(q); };
      recentBox.appendChild(b);
    });
  }

  function run(q) {
    q = q.trim();
    if (!q) return;
    button.disabled = true;
    status.className = 'status';
    status.textContent = 'Searching ' + q + '...';
    var started = Date.now();
    fetch('/api/check?q=' + encodeURIComponent(q))
      .then(function (r) { return r.text().then(function (t) { return { ok: r.ok, text: t }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.text);
        results.innerHTML = r.text;
        status.textContent = 'Done in ' + ((Date.now() - started) / 1000).toFixed(1) + ' s';
        saveRecent(q);
        history.replaceState(null, '', '?q=' + encodeURIComponent(q));
      })
      .catch(function (err) {
        status.className = 'status error';
        status.textContent = err.message || String(err);
      })
      .then(function () { button.disabled = false; input.focus(); input.select(); });
  }

  form.addEventListener('submit', function (ev) { ev.preventDefault(); run(input.value); });
  drawRecent();
  var start = new URLSearchParams(location.search).get('q');
  if (start) { input.value = start; run(start); }
})();
</script>
</body>
</html>`;
}

function listen(server, port, tries) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      if (err.code === 'EADDRINUSE' && tries > 0) resolve(listen(server, port + 1, tries - 1));
      else reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve(port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

async function main(argv) {
  const { opts } = u.parseArgs(argv, check.commonSpec({ number: { port: 4517 }, boolean: ['noOpen'] }));
  if (opts.help) { console.log(HELP); return 0; }
  opts.prefixList = check.prefixList(opts.prefixes);

  await u.preflight();
  const first = await u.findRepos(opts.path);
  if (first.repos.length === 0) {
    throw new Error(`No GitHub repositories found in ${first.base}. Run it from the folder that holds your clones, or use --path / GITFLOW_PR_PATH.`);
  }

  const server = http.createServer(async (req, res) => {
    // Only answer requests addressed to this computer (blocks DNS rebinding from web pages).
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (host !== '127.0.0.1' && host !== 'localhost') {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        const { base, repos } = await u.findRepos(opts.path);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(page(base, repos.length, opts.develop));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/check') {
        const queries = [...new Set(check.split([url.searchParams.get('q') || '']))];
        if (!queries.length) throw new Error('Type an issue key or a branch name.');
        if (queries.length > 20) throw new Error('Up to 20 keys or branches at a time.');
        const { repos } = await u.findRepos(opts.path); // picks up new clones without a restart
        const sections = await u.pool(queries, 3, (q) => check.gather(q, repos, opts));
        const failed = sections.find((s) => !s || s.error);
        if (failed) throw new Error(failed.error || 'Search failed');
        console.log(u.color.gray(`  searched: ${queries.join(' ')}`));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(check.renderSections(sections, opts));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(err && err.message ? err.message : String(err));
    }
  });

  const port = await listen(server, opts.port, 10);
  const address = `http://127.0.0.1:${port}`;
  console.log(`${u.color.bold('gpr ui')} running at ${address}`);
  console.log(u.color.gray(`${first.repos.length} repositories in ${first.base}. Press Ctrl+C to stop.`));
  if (!opts.noOpen) u.openUrl(address);

  await new Promise((resolve) => {
    const stop = () => {
      server.close(() => resolve());
      if (server.closeAllConnections) server.closeAllConnections(); // browsers keep connections open
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
  return 0;
}

module.exports = { main, HELP };
