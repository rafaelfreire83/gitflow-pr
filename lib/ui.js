'use strict';

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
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
  --auto-stop           stop by itself about a minute after the page is closed
                        (used by the icon from "gpr shortcut", which runs without a window)
  -h, --help            show this help`;

function page(base, repoCount, develop) {
  const e = u.escapeHtml;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>gitflow-pr</title>
${u.FAVICON_TAG}
<style>${check.CSS}
.bar { display: flex; gap: 8px; margin: 8px 0 6px; position: relative; }
.field { flex: 1; position: relative; }
.field input { width: 100%; box-sizing: border-box; }
.suggest { position: absolute; left: 0; right: 0; top: 100%; margin: 4px 0 0; padding: 4px 0; list-style: none; background: #fff; border: 1px solid #dfe1e6; border-radius: 6px; box-shadow: 0 4px 12px rgba(9,30,66,.15); z-index: 10; max-height: 360px; overflow-y: auto; }
.suggest[hidden] { display: none; }
.suggest li { display: flex; justify-content: space-between; gap: 12px; padding: 7px 12px; cursor: pointer; font-size: 14px; }
.suggest li.active, .suggest li:hover { background: #deebff; }
.suggest .name { font-family: Consolas, Menlo, monospace; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.suggest .key { font-weight: 600; }
.suggest .detail { color: #6b778c; font-size: 12px; white-space: nowrap; }
.suggest mark { background: #fff0b3; color: inherit; padding: 0; }
.loaded { color: #97a0af; font-size: 12px; }
.loaded a { cursor: pointer; }
.bar input { font: inherit; font-size: 16px; padding: 10px 12px; border: 1px solid #c1c7d0; border-radius: 6px; background: #fff; color: #172b4d; }
.bar input:focus { outline: 2px solid #4c9aff; border-color: #4c9aff; }
.bar button { font: inherit; font-size: 15px; padding: 10px 18px; border: 0; border-radius: 6px; background: #0052cc; color: #fff; cursor: pointer; }
.bar button:disabled { background: #97a0af; cursor: default; }
.hint { color: #6b778c; font-size: 13px; margin-bottom: 18px; }
.recent { display: flex; flex-wrap: wrap; gap: 6px; margin: -8px 0 18px; }
.recent .chip { display: inline-flex; align-items: center; border: 1px solid #dfe1e6; border-radius: 12px; background: #fff; overflow: hidden; }
.recent .chip button { font: inherit; font-size: 12px; border: 0; background: none; color: #42526e; cursor: pointer; }
.recent .chip .run { padding: 2px 4px 2px 10px; }
.recent .chip .del { padding: 2px 8px 2px 4px; color: #97a0af; font-size: 14px; line-height: 1; }
.recent .chip .del:hover { color: #bf2600; }
.recent .chip:hover { border-color: #c1c7d0; }
.recent .clear { font: inherit; font-size: 12px; border: 0; background: none; color: #6b778c; cursor: pointer; text-decoration: underline; padding: 2px 4px; }
.status { color: #6b778c; font-size: 14px; margin: 12px 0; }
.error { color: #bf2600; }
#results h1 { margin-top: 28px; }
</style>
</head>
<body>
<h1 style="margin-top:0">gitflow-pr</h1>
<div class="meta">${repoCount} repositories in <span class="mono">${e(base)}</span> · compared with <strong>${e(develop)}</strong></div>
<form class="bar" id="f">
  <div class="field">
    <input id="q" autocomplete="off" spellcheck="false" autofocus placeholder="ABC-123  feat/push-notification  ABC-124" role="combobox" aria-autocomplete="list" aria-controls="suggest" aria-expanded="false">
    <ul class="suggest" id="suggest" role="listbox" hidden></ul>
  </div>
  <button id="go" type="submit">Search</button>
</form>
<div class="hint">Issue keys or branch names, separated by spaces or commas. Suggestions come from the branches of your repositories. <span class="loaded" id="loaded">Loading branches...</span> <span class="loaded">· <a id="stop" title="Stop the gitflow-pr server">stop</a></span></div>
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
  var list = document.getElementById('suggest');
  var loaded = document.getElementById('loaded');
  var data = { branches: [], keys: [] };
  var items = [];
  var active = -1;

  function loadBranches(refresh) {
    loaded.textContent = 'Loading branches...';
    fetch('/api/branches' + (refresh ? '?refresh=1' : ''))
      .then(function (r) { if (!r.ok) throw new Error('failed'); return r.json(); })
      .then(function (d) {
        data = d;
        loaded.innerHTML = '';
        loaded.appendChild(document.createTextNode(d.branches.length + ' branches in ' + d.repos + ' repositories · '));
        var a = document.createElement('a');
        a.textContent = 'refresh';
        a.onclick = function () { loadBranches(true); };
        loaded.appendChild(a);
      })
      .catch(function () { loaded.textContent = 'Could not load branches for suggestions.'; });
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function highlight(text, token) {
    var i = text.toLowerCase().indexOf(token.toLowerCase());
    if (i < 0 || !token) return esc(text);
    return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + token.length)) + '</mark>' + esc(text.slice(i + token.length));
  }
  function currentToken() {
    var v = input.value;
    var end = input.selectionStart == null ? v.length : input.selectionStart;
    var start = v.slice(0, end).search(/[^\\s,]*$/);
    return { start: start, end: end, text: v.slice(start, end) };
  }
  function closeList() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    items = [];
    active = -1;
  }
  function render(token) {
    list.innerHTML = '';
    items.forEach(function (it, i) {
      var li = document.createElement('li');
      li.setAttribute('role', 'option');
      if (i === active) li.className = 'active';
      li.innerHTML = '<span class="name' + (it.isKey ? ' key' : '') + '">' + highlight(it.value, token) + '</span><span class="detail">' + esc(it.detail) + '</span>';
      li.onmousedown = function (ev) { ev.preventDefault(); choose(i); };
      list.appendChild(li);
    });
    list.hidden = items.length === 0;
    input.setAttribute('aria-expanded', items.length ? 'true' : 'false');
  }
  function suggest() {
    var tok = currentToken();
    var q = tok.text.toLowerCase();
    if (q.length < 1) { closeList(); return; }
    var out = [];
    data.keys.forEach(function (k) {
      var i = k.key.toLowerCase().indexOf(q);
      if (i >= 0) out.push({ value: k.key, isKey: true, rank: i === 0 ? 0 : 2, detail: k.branches.length === 1 ? k.branches[0] : k.branches.length + ' branches' });
    });
    data.branches.forEach(function (b) {
      var i = b.name.toLowerCase().indexOf(q);
      if (i >= 0) out.push({ value: b.name, isKey: false, rank: i === 0 ? 1 : 3, detail: b.repos.length === 1 ? b.repos[0] : b.repos.length + ' repositories' });
    });
    out.sort(function (a, b) { return a.rank - b.rank || a.value.localeCompare(b.value); });
    items = out.slice(0, 12);
    active = items.length ? 0 : -1;
    render(tok.text);
  }
  function choose(i) {
    var it = items[i];
    if (!it) return;
    var tok = currentToken();
    var v = input.value;
    var after = v.slice(tok.end).replace(/^[^\\s,]*/, '');
    input.value = v.slice(0, tok.start) + it.value + ' ' + after.replace(/^\\s+/, '');
    var pos = tok.start + it.value.length + 1;
    input.setSelectionRange(pos, pos);
    closeList();
    input.focus();
  }

  input.addEventListener('input', suggest);
  input.addEventListener('click', suggest);
  input.addEventListener('blur', function () { setTimeout(closeList, 100); });
  input.addEventListener('keydown', function (ev) {
    if (list.hidden) return;
    if (ev.key === 'ArrowDown') { ev.preventDefault(); active = (active + 1) % items.length; render(currentToken().text); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); active = (active - 1 + items.length) % items.length; render(currentToken().text); }
    else if (ev.key === 'Enter' || ev.key === 'Tab') { if (active >= 0) { ev.preventDefault(); choose(active); } }
    else if (ev.key === 'Escape') { ev.preventDefault(); closeList(); }
  });

  function loadRecent() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; }
  }
  function storeRecent(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 8))); } catch (e) { /* ignore */ }
    drawRecent();
  }
  function saveRecent(q) {
    var list = loadRecent().filter(function (x) { return x !== q; });
    list.unshift(q);
    storeRecent(list);
  }
  function removeRecent(q) {
    storeRecent(loadRecent().filter(function (x) { return x !== q; }));
  }
  function drawRecent() {
    recentBox.innerHTML = '';
    var list = loadRecent();
    list.forEach(function (q) {
      var chip = document.createElement('span');
      chip.className = 'chip';
      var run1 = document.createElement('button');
      run1.type = 'button';
      run1.className = 'run';
      run1.textContent = q;
      run1.title = 'Search again';
      run1.onclick = function () { input.value = q; run(q); };
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.textContent = '\u00d7';
      del.title = 'Remove';
      del.setAttribute('aria-label', 'Remove ' + q);
      del.onclick = function () { removeRecent(q); };
      chip.appendChild(run1);
      chip.appendChild(del);
      recentBox.appendChild(chip);
    });
    if (list.length > 1) {
      var clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'clear';
      clear.textContent = 'clear';
      clear.onclick = function () { storeRecent([]); };
      recentBox.appendChild(clear);
    }
  }

  function run(q) {
    q = q.trim();
    if (!q) return;
    button.disabled = true;
    status.className = 'status';
    status.textContent = 'Searching ' + q + '...';
    var started = Date.now();
    fetch('/api/check?q=' + encodeURIComponent(q))
      .then(function (r) { return r.text().then(function (t) { return { ok: r.ok, text: t, found: Number(r.headers.get('X-Gpr-Found') || 0) }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.text);
        results.innerHTML = r.text;
        status.textContent = 'Done in ' + ((Date.now() - started) / 1000).toFixed(1) + ' s';
        if (r.found > 0) saveRecent(q); // only keep searches that found something
        history.replaceState(null, '', '?q=' + encodeURIComponent(q));
      })
      .catch(function (err) {
        status.className = 'status error';
        status.textContent = err.message || String(err);
      })
      .then(function () { button.disabled = false; input.focus(); input.select(); });
  }

  form.addEventListener('submit', function (ev) { ev.preventDefault(); closeList(); run(input.value); });

  // Keep the server alive while this page is open (it may stop by itself once the page is closed).
  var beat = setInterval(function () { fetch('/api/ping', { cache: 'no-store' }).catch(function () {}); }, 20000);

  // Live link with the server: opening gitflow-pr again refreshes this tab instead of opening a new one,
  // and the tab comes back by itself when the server is started again.
  function flashTitle() {
    var original = 'gitflow-pr';
    var n = 0;
    var timer = setInterval(function () {
      document.title = (n % 2 === 0) ? '\u25CF gitflow-pr (updated)' : original;
      if (++n > 10) { clearInterval(timer); document.title = original; }
    }, 600);
  }
  if (sessionStorage.getItem('gpr-flash')) { sessionStorage.removeItem('gpr-flash'); flashTitle(); }
  if (window.EventSource) {
    var lostConnection = false;
    var events = new EventSource('/api/events');
    events.addEventListener('reload', function () {
      try { sessionStorage.setItem('gpr-flash', '1'); } catch (e) { /* ignore */ }
      location.reload();
    });
    events.onerror = function () { lostConnection = true; };
    events.onopen = function () {
      if (lostConnection) {
        try { sessionStorage.setItem('gpr-flash', '1'); } catch (e) { /* ignore */ }
        location.reload();
      }
    };
  }
  document.getElementById('stop').onclick = function () {
    fetch('/api/stop', { method: 'POST', headers: { 'X-Gpr': '1' } }).catch(function () {}).then(function () {
      clearInterval(beat);
      document.body.innerHTML = '<h1>gitflow-pr stopped</h1><p class="meta">You can close this tab. Open the icon or run <span class="mono">gpr ui</span> to start it again.</p>';
    });
  };
  drawRecent();
  loadBranches(false);
  var start = new URLSearchParams(location.search).get('q');
  if (start) { input.value = start; run(start); }
})();
</script>
</body>
</html>`;
}

// All branch names of every repository, for the search box suggestions. Cached for a minute.
let branchCache = { at: 0, data: null, pending: null };
const KEY_IN_NAME = /[A-Z][A-Z0-9]+-\d+/g;

function loadBranches(opts, force) {
  if (!force && branchCache.data && Date.now() - branchCache.at < 60000) return Promise.resolve(branchCache.data);
  if (branchCache.pending) return branchCache.pending;
  branchCache.pending = (async () => {
    const { repos } = await u.findRepos(opts.path);
    const lists = await u.pool(repos, opts.parallel, async (repo) => {
      const r = await u.exec('gh', ['api', `repos/${repo.full}/branches?per_page=100`, '--paginate', '--jq', '.[].name']);
      return r.ok ? r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
    });
    const byName = new Map();
    lists.forEach((names, i) => {
      for (const n of Array.isArray(names) ? names : []) {
        if (!byName.has(n)) byName.set(n, []);
        byName.get(n).push(repos[i].name);
      }
    });
    const branches = [...byName].map(([name, inRepos]) => ({ name, repos: inRepos.sort() }));
    const byKey = new Map();
    for (const b of branches) {
      for (const k of b.name.toUpperCase().match(KEY_IN_NAME) || []) {
        if (!byKey.has(k)) byKey.set(k, new Set());
        byKey.get(k).add(b.name);
      }
    }
    const keys = [...byKey].map(([key, names]) => ({ key, branches: [...names].sort() }));
    const data = { branches, keys, repos: repos.length, at: new Date().toISOString() };
    branchCache = { at: Date.now(), data, pending: null };
    return data;
  })().catch((err) => {
    branchCache.pending = null;
    throw err;
  });
  return branchCache.pending;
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

// Is a gitflow-pr server already answering on this port?
function alreadyRunning(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/ping', timeout: 1500 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve(body === 'gitflow-pr'));
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

// Without a terminal window there is nowhere to print errors, so show them in the browser.
function showErrorPage(message) {
  const e = u.escapeHtml;
  const file = path.join(os.tmpdir(), 'gitflow-pr-error.html');
  fs.writeFileSync(file, `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>gitflow-pr</title>${u.FAVICON_TAG}<style>${check.CSS}</style></head><body>
<h1>gitflow-pr could not start</h1>
<div class="notice">${e(message)}</div>
<p class="meta">Fix the problem above and open the icon again. To see more details, run <span class="mono">gpr ui</span> in a terminal.</p>
</body></html>`, 'utf8');
  u.openInBrowser(file);
}

async function main(argv) {
  const { opts } = u.parseArgs(argv, check.commonSpec({ number: { port: 4517 }, boolean: ['noOpen', 'autoStop'] }));
  if (opts.help) { console.log(HELP); return 0; }
  try {
    return await serve(opts);
  } catch (err) {
    if (opts.autoStop) showErrorPage(err && err.message ? err.message : String(err));
    throw err;
  }
}

let lastSeen = Date.now();
let pageOpened = false;
let stop = () => {};
const pages = new Set(); // open pages, connected to /api/events

function broadcastReload() {
  for (const res of pages) {
    try { res.write('event: reload\ndata: 1\n\n'); } catch { /* closed */ }
  }
  return pages.size;
}

// Asks a running server to refresh its open pages. Returns how many pages it refreshed, or -1.
function askToRefresh(port) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/open', method: 'POST', headers: { 'X-Gpr': '1' }, timeout: 2000 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve(Number(body) >= 0 ? Number(body) : -1));
    });
    req.on('error', () => resolve(-1));
    req.on('timeout', () => { req.destroy(); resolve(-1); });
    req.end();
  });
}

async function serve(opts) {
  opts.prefixList = check.prefixList(opts.prefixes);

  // A second launch (for example, a second double click on the icon) just reopens the page.
  if (await alreadyRunning(opts.port)) {
    const address = `http://127.0.0.1:${opts.port}`;
    const refreshed = opts.noOpen ? 0 : await askToRefresh(opts.port);
    if (refreshed > 0) {
      console.log(`gitflow-pr is already running at ${address}; refreshed the open page.`);
    } else {
      console.log(`gitflow-pr is already running at ${address}`);
      if (!opts.noOpen) u.openUrl(address);
    }
    return 0;
  }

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
    lastSeen = Date.now();
    try {
      if (req.method === 'GET' && url.pathname === '/favicon.ico') {
        // For browsers that ask for /favicon.ico directly (and for bookmarks).
        res.writeHead(200, { 'Content-Type': 'image/x-icon', 'Cache-Control': 'max-age=86400' });
        res.end(fs.readFileSync(path.join(__dirname, '..', 'assets', 'gitflow-pr.ico')));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/ping') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end('gitflow-pr');
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        res.write('retry: 1000\n\n'); // reconnect quickly after a restart
        pages.add(res);
        pageOpened = true;
        const keepAlive = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } }, 15000);
        req.on('close', () => { clearInterval(keepAlive); pages.delete(res); });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/open') {
        if (req.headers['x-gpr'] !== '1') {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(String(broadcastReload()));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/stop') {
        // The custom header can't be sent by other web sites without a CORS preflight, which we never allow.
        if (req.headers['x-gpr'] !== '1') {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('stopped');
        console.log('Stopped from the page.');
        setTimeout(stop, 100);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/') {
        pageOpened = true;
        const { base, repos } = await u.findRepos(opts.path);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(page(base, repos.length, opts.develop));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/branches') {
        const data = await loadBranches(opts, url.searchParams.get('refresh') === '1');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(data));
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
        const found = sections.filter((s) => s.withBranch > 0).length;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Gpr-Found': String(found) });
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

  loadBranches(opts).catch(() => {}); // warm up the suggestions while the browser opens
  const port = await listen(server, opts.port, 10);
  const address = `http://127.0.0.1:${port}`;
  console.log(`${u.color.bold('gitflow-pr')} running at ${address}`);
  console.log(u.color.gray(`${first.repos.length} repositories in ${first.base}. Press Ctrl+C to stop.`));
  if (!opts.noOpen) {
    // A tab left open from an earlier run reconnects by itself within a second or two.
    await new Promise((r) => setTimeout(r, Number(process.env.GITFLOW_PR_RECONNECT_MS) || 2500));
    if (pages.size > 0) console.log(u.color.gray('Refreshed the page that was already open.'));
    else u.openUrl(address);
  }

  await new Promise((resolve) => {
    let stopped = false;
    stop = () => {
      if (stopped) return;
      stopped = true;
      server.close(() => resolve());
      if (server.closeAllConnections) server.closeAllConnections(); // browsers keep connections open
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    if (opts.autoStop) {
      // The open page pings every 20 s. Stop a minute after the last sign of life,
      // or after 3 minutes if the page was never opened.
      const grace = Number(process.env.GITFLOW_PR_AUTOSTOP_MS) || 60000;
      const timer = setInterval(() => {
        if (pages.size > 0) lastSeen = Date.now(); // a connected page counts as in use
        const idle = Date.now() - lastSeen;
        if ((pageOpened && idle > grace) || (!pageOpened && idle > grace * 3)) {
          clearInterval(timer);
          console.log('No page open any more, stopping.');
          stop();
        }
      }, Math.min(5000, Math.max(250, grace / 4)));
      timer.unref();
    }
  });
  return 0;
}

module.exports = { main, HELP };
