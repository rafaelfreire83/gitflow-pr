'use strict';

// gpr run: puts an issue's branch in your local clones and starts the apps you listed in the config,
// so you can try it on your machine. Nothing is pushed: it only fetches, switches branches and starts apps.

const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const u = require('./util');
const check = require('./check');

const HELP = `Usage: gpr run <ISSUE-KEY | branch> [options]
       gpr run --reset
       gpr run --status
       gpr run --stop [app names]
       gpr run --up <app names>

Tries an issue on your computer:
  1. stops if any local clone has uncommitted changes (nothing is touched);
  2. fetches every clone and switches to the issue's branch where it exists;
     the other clones go to the base branch (main), fast-forward only;
  3. installs dependencies when the lock file changed;
  4. starts the apps of the changed repositories in the background, each with a log file.

The apps come from the "run" section of the config file (see the README).
Nothing is pushed and no pull request is touched.

Options:
  --path <folder>       folder with your clones   (env GITFLOW_PR_PATH, default: current folder)
  --prefixes <list>     branch prefixes           (env GITFLOW_PR_PREFIXES, default: feature,bugfix,fix,hotfix)
  --base <branch>       branch for the other clones (config run.base, default: main)
  --all                 start every app, not only the changed ones
  --apps <names>        start these apps (comma-separated), changed or not
  --up <names>          start these apps on the branches checked out now, without switching
  --no-start            only switch branches
  --reset               put every clone back on the base branch
  --status              show the apps and whether they are running
  --log <app>           show the last lines of an app's log
  --stop                stop the running apps (all, or the names given)
  --open <app>          start the app if needed and open it in a window of its own (used by app icons)
  --vars                show the shared values (run.vars), such as the API address
  --set <K=V,...>       change shared values; restart the apps that use them
  -h, --help            show this help`;

// ---------- config ----------

// run.vars: values the apps share, such as the API address. "{NAME}" in an app's command, env or url is replaced
// by vars.NAME, so the page can change them without editing each app. run.presets: named sets of vars.
function strMap(o) {
  const out = {};
  if (o && typeof o === 'object' && !Array.isArray(o)) for (const [k, v] of Object.entries(o)) if (/^[A-Za-z_][\w-]*$/.test(k)) out[k] = v == null ? '' : String(v);
  return out;
}
function fill(text, vars) {
  return String(text).replace(/\{([A-Za-z_][\w-]*)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : m));
}
function usesVar(a, k) {
  const tag = '{' + k + '}';
  return [a.command, a.url || '', ...Object.values(a.env && typeof a.env === 'object' ? a.env : {})].some((x) => String(x).includes(tag));
}

function runConfig(opts = {}) {
  const raw = u.readConfig().run || {};
  const vars = strMap(raw.vars);
  const presets = {};
  if (raw.presets && typeof raw.presets === 'object') for (const [p, v] of Object.entries(raw.presets)) presets[p] = strMap(v);
  const rawApps = (Array.isArray(raw.apps) ? raw.apps : []).filter((a) => a && a.name && a.command);
  const apps = rawApps.map((a) => ({
    name: String(a.name),
    repo: a.repo ? String(a.repo) : '',
    dir: a.dir ? path.resolve(u.expandHome(String(a.dir))) : '',
    command: fill(a.command, vars),
    env: Object.fromEntries(Object.entries(a.env && typeof a.env === 'object' ? a.env : {}).map(([k, v]) => [k, fill(v, vars)])),
    vars: Object.keys(vars).filter((k) => usesVar(a, k)),
    port: Number(a.port) || 0,
    url: a.url ? fill(a.url, vars) : (Number(a.port) ? `http://localhost:${Number(a.port)}` : ''),
    install: a.install === false ? '' : String(a.install || 'npm ci'),
    lockfile: String(a.lockfile || 'package-lock.json'),
    // "420,860": size of the window that "open as app" uses (a phone, for a PWA). Empty: the browser decides.
    window: a.window ? String(a.window) : '',
    icon: a.icon ? String(a.icon) : '',
  }));
  const extraDirs = (Array.isArray(raw.dirs) ? raw.dirs : []).map((d) => path.resolve(u.expandHome(String(d))));
  // run.ports: a fixed set of ports the apps share (e.g. the only ones the API accepts). Each app gets a free one
  // when it starts, through {PORT} in its command, env or url, so at most that many apps run at once.
  const ports = (Array.isArray(raw.ports) ? raw.ports : []).map(Number).filter((p) => p > 0);
  if (ports.length) {
    apps.forEach((a, i) => { a.port = 0; if (!rawApps[i].url) a.url = 'http://localhost:{PORT}'; });
  }
  return {
    ports,
    // true: only the clones that have an app switch branches; the others (e.g. servers used from the cloud) are only checked.
    onlyAppRepos: raw.onlyAppRepos === true,
    base: opts.base || raw.base || 'main',
    // true: on Windows each app opens in its own terminal window, as before. Default: in the background with a log file.
    windows: raw.windows === true,
    // Browser for "open as app" (a Chromium one: msedge, chrome, brave). Default: msedge on Windows, chrome elsewhere.
    browser: raw.browser ? String(raw.browser) : '',
    // "app": each running app gets a link that opens it in a window with no address bar (--app).
    openAs: raw.openAs === 'app' ? 'app' : '',
    block: (Array.isArray(raw.block) ? raw.block : []).map(String).filter(Boolean),
    // Generated files that the apps rewrite when they start (e.g. src/routeTree.gen.ts): restored, never block.
    generated: (Array.isArray(raw.generated) ? raw.generated : []).map((g) => String(g).replace(/\\/g, '/')).filter(Boolean),
    apps,
    extraDirs,
    vars,
    presets,
  };
}

// The shared values, the presets and which apps use each value.
function varsInfo(opts) {
  const cfg = runConfig(opts);
  const usedBy = {};
  for (const k of Object.keys(cfg.vars)) usedBy[k] = cfg.apps.filter((a) => a.vars.includes(k)).map((a) => a.name);
  return { vars: cfg.vars, presets: cfg.presets, usedBy };
}

// Saves new values for existing vars. Refuses a blocked address. Returns the names of the apps whose settings changed.
function setVars(opts, values) {
  const cfg = runConfig(opts);
  const changed = {};
  for (const [k, v] of Object.entries(strMap(values))) {
    if (!Object.prototype.hasOwnProperty.call(cfg.vars, k)) throw new Error(`Unknown value: ${k}`);
    const val = v.trim();
    const bad = cfg.block.find((b) => val.toLowerCase().includes(b.toLowerCase()));
    if (bad) throw new Error(`${k}: ${bad} is blocked in this config`);
    if (val !== cfg.vars[k]) changed[k] = val;
  }
  if (!Object.keys(changed).length) return { changed: [], apps: [] };
  const all = u.readConfig();
  all.run = all.run || {};
  all.run.vars = { ...(all.run.vars || {}), ...changed };
  u.writeConfig(all);
  const apps = cfg.apps.filter((a) => a.vars.some((k) => k in changed)).map((a) => a.name);
  return { changed: Object.keys(changed), apps };
}

// Every local clone to switch: the clones of the repositories in use, the app folders and run.dirs.
async function clones(opts, cfg) {
  const byDir = new Map();
  const add = (dir, full) => {
    if (!dir || !fs.existsSync(path.join(dir, '.git'))) return;
    const key = path.resolve(dir).toLowerCase();
    if (!byDir.has(key)) byDir.set(key, { dir: path.resolve(dir), name: path.basename(dir), full: full || '' });
  };
  try {
    const { repos } = await u.listRepos(opts);
    for (const r of repos) add(r.dir, r.full);
  } catch { /* no folder is fine when the apps give their folders */ }
  for (const a of cfg.apps) if (a.dir) add(a.dir, a.repo);
  for (const d of cfg.extraDirs) add(d, '');
  const list = [...byDir.values()];
  await u.pool(list, 8, async (c) => {
    if (c.full) return;
    const r = await u.exec('git', ['-C', c.dir, 'remote', 'get-url', 'origin']);
    c.full = (r.ok && u.parseGithubRemote(r.stdout)) || '';
  });
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

// The app of a clone: by repository name (owner/name) or by folder.
function appsOf(clone, cfg) {
  return cfg.apps.filter((a) => (a.repo && clone.full && a.repo.toLowerCase() === clone.full.toLowerCase())
    || (a.dir && a.dir.toLowerCase() === clone.dir.toLowerCase()));
}

// ---------- git ----------

const git = (dir, args, o) => u.exec('git', ['-C', dir, ...args], o);

// Changed files, leaving out the generated ones, which are put back as they were in the commit.
async function dirty(dir, generated = []) {
  const r = await git(dir, ['status', '--porcelain']);
  if (!r.ok) return false;
  const files = r.stdout.split(/\r?\n/).filter(Boolean).map((l) => ({ code: l.slice(0, 2), file: l.slice(3).replace(/^"|"$/g, "") }));
  const gen = files.filter((f) => f.code.trim() === 'M' && generated.includes(f.file));
  if (gen.length) await git(dir, ['checkout', '--', ...gen.map((f) => f.file)]);
  return files.length > gen.length;
}

async function remoteBranches(dir) {
  const r = await git(dir, ['branch', '-r', '--format=%(refname:short)']);
  return r.stdout.split(/\r?\n/).map((s) => s.trim().replace(/^origin\//, '')).filter((s) => s && s !== 'HEAD' && s !== 'origin');
}

function matchBranches(branches, query, prefixes) {
  if (/^[A-Za-z][A-Za-z0-9]*-\d+$/.test(query)) {
    const key = query.toUpperCase();
    return branches.filter((b) => prefixes.some((p) => b.toUpperCase().startsWith(`${p.toUpperCase()}/${key}-`) || b.toUpperCase() === `${p.toUpperCase()}/${key}`));
  }
  return branches.filter((b) => b === query);
}

// Switches to the branch and brings it up to date with origin, fast-forward only.
async function switchTo(dir, branch) {
  const local = await git(dir, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]);
  const sw = local.ok
    ? await git(dir, ['switch', '--quiet', branch])
    : await git(dir, ['switch', '--quiet', '--track', `origin/${branch}`]);
  if (!sw.ok) return { ok: false, error: (sw.stderr || 'git switch failed').trim() };
  const ff = await git(dir, ['merge', '--ff-only', '--quiet', `origin/${branch}`]);
  if (!ff.ok) return { ok: false, error: `local ${branch} has commits that are not on origin; left as it is` };
  const sha = await git(dir, ['rev-parse', '--short', 'HEAD']);
  return { ok: true, sha: sha.stdout.trim() };
}

// ---------- the flow ----------

// Switches every clone. Returns { rows, changed } or throws when a clone has local changes.
async function prepare(query, opts) {
  const cfg = runConfig(opts);
  const prefixes = check.prefixList(opts.prefixes || 'feature,bugfix,fix,hotfix');
  const list = await clones(opts, cfg);
  if (!list.length) throw new Error('No local clones found. Set --path / GITFLOW_PR_PATH, or give the app folders in the config (run.apps[].dir).');

  // With run.onlyAppRepos, a clone without an app (e.g. a server used from the cloud) is never switched.
  const switches = (c) => !cfg.onlyAppRepos || appsOf(c, cfg).length > 0;
  const dirtyOnes = (await u.pool(list.filter(switches), 8, async (c) => ((await dirty(c.dir, cfg.generated)) ? c.name : null))).filter(Boolean);
  if (dirtyOnes.length) {
    const err = new Error(`Uncommitted changes in: ${dirtyOnes.join(', ')}. Nothing was changed. Commit, stash or discard them and try again.`);
    err.dirty = dirtyOnes;
    throw err;
  }

  const rows = await u.pool(list, 6, async (c) => {
    // No password prompt and a time limit, so a clone that cannot reach origin does not hang the whole run.
    const f = await git(c.dir, ['fetch', '--prune', '--quiet', 'origin'], { timeout: 90000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    let found = [];
    if (query) found = matchBranches(await remoteBranches(c.dir), query, prefixes);
    const apps = appsOf(c, cfg).map((a) => a.name);
    if (!switches(c)) {
      const cur = await git(c.dir, ['rev-parse', '--abbrev-ref', 'HEAD']);
      return {
        name: c.name, full: c.full, dir: c.dir, branch: cur.stdout.trim(), issueBranch: found[0] || '', changed: false, cloud: true,
        hasBranch: found.length > 0, others: found.slice(1), fetchFailed: !f.ok, ok: true, sha: '', error: '', apps,
      };
    }
    const target = found.length ? found[0] : cfg.base;
    const res = await switchTo(c.dir, target);
    return {
      name: c.name, full: c.full, dir: c.dir, branch: target, changed: found.length > 0,
      others: found.slice(1), fetchFailed: !f.ok, ok: res.ok, sha: res.sha || '', error: res.error || '',
      apps,
    };
  });
  return { rows, base: cfg.base, cfg };
}

function lockHash(dir, lockfile) {
  const file = path.join(dir, lockfile);
  if (!fs.existsSync(file)) return '';
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function shell(command, cwd, env) {
  return new Promise((resolve) => {
    const child = spawn(command, { cwd, env, shell: true, windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', (e) => resolve({ ok: false, out: e.message }));
    child.on('close', (code) => resolve({ ok: code === 0, out }));
  });
}

// Installs dependencies only when the lock file changed since the last install.
async function install(app, dir) {
  if (!app.install) return { skipped: true };
  const hash = lockHash(dir, app.lockfile);
  if (!hash) return { skipped: true };
  const mark = path.join(dir, 'node_modules', '.gitflow-pr-lock');
  try { if (fs.readFileSync(mark, 'utf8').trim() === hash) return { skipped: true }; } catch { /* first time */ }
  const r = await shell(app.install, dir, process.env);
  if (!r.ok) return { ok: false, error: `${app.install} failed: ${r.out.trim().split(/\r?\n/).slice(-3).join(' ')}` };
  try { fs.mkdirSync(path.dirname(mark), { recursive: true }); fs.writeFileSync(mark, hash + '\n'); } catch { /* not critical */ }
  return { ok: true, installed: true };
}

// Refuses to start an app whose command or environment points to a blocked address (e.g. production).
function blocked(app, cfg) {
  const text = [app.command, ...Object.values(app.env).map(String)].join(' ').toLowerCase();
  return cfg.block.find((b) => text.includes(b.toLowerCase())) || '';
}

function logFile(name) {
  return path.join(path.dirname(u.configFile()), 'logs', `${String(name).replace(/[^\w.-]+/g, '_')}.log`);
}

// The last lines of an app's log (ANSI colors removed).
function readLog(opts, name, lines = 200) {
  const app = runConfig(opts).apps.find((a) => a.name === name);
  if (!app) throw new Error(`No app named ${name}`);
  const file = logFile(app.name);
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return { name: app.name, file, lines: [] }; }
  const all = text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/);
  return { name: app.name, file, lines: all.slice(-lines) };
}

// Starts the app in the background with a log file (or in its own window on Windows when run.windows is true).
function startApp(app, dir, cfg = {}) {
  const env = { ...process.env };
  for (const [k, v] of Object.entries(app.env)) env[k] = String(v);
  const title = `${app.name}${app.port ? ' :' + app.port : ''}`;
  if (process.platform === 'win32' && cfg.windows) {
    const line = `start "${title.replace(/"/g, '')}" /D "${dir}" cmd.exe /k "${app.command}"`;
    const child = spawn('cmd.exe', ['/d', '/s', '/c', `"${line}"`], { env, detached: true, stdio: 'ignore', windowsVerbatimArguments: true });
    child.unref();
    return { how: 'window', title };
  }
  const log = logFile(app.name);
  fs.mkdirSync(path.dirname(log), { recursive: true });
  // runner.js runs detached and hidden, and keeps the app as its own child so the output reaches the log.
  const child = spawn(process.execPath, [path.join(__dirname, 'runner.js'), log, app.command],
    { cwd: dir, env, detached: true, windowsHide: true, stdio: 'ignore' });
  child.unref();
  return { how: 'background', log, pid: child.pid };
}

function portOpen(port, host) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host });
    const done = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(700, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

const listening = async (port) => (await portOpen(port, '127.0.0.1')) || (await portOpen(port, '::1'));

// Stops whatever listens on the app's port. On Windows it closes the whole window that runs it.
async function stopPort(port) {
  if (!port) return { ok: false, error: 'no port in the config' };
  if (process.platform === 'win32') {
    const ps = `$ids = Get-NetTCPConnection -LocalPort ${Number(port)} -State Listen -ErrorAction SilentlyContinue | ForEach-Object OwningProcess | Sort-Object -Unique
foreach ($id in $ids) {
  $top = $id; $x = $id
  for ($i = 0; $i -lt 8; $i++) {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$x"
    if (-not $p) { break }
    if ($p.Name -eq 'cmd.exe' -or $p.Name -eq 'powershell.exe' -or $p.Name -eq 'pwsh.exe') { $top = $p.ProcessId; break }
    if ($p.Name -ne 'node.exe') { break }
    $top = $p.ProcessId; $x = $p.ParentProcessId
  }
  taskkill /PID $top /T /F | Out-Null
}`;
    await u.exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
  } else {
    const r = await u.exec('lsof', ['-ti', `tcp:${Number(port)}`, '-sTCP:LISTEN']);
    for (const pid of r.stdout.split(/\s+/).filter(Boolean)) { try { process.kill(Number(pid), 'SIGTERM'); } catch { /* gone */ } }
  }
  for (let i = 0; i < 20; i++) {
    if (!(await listening(port))) return { ok: true };
    await new Promise((res) => setTimeout(res, 250));
  }
  return { ok: false, error: `port ${port} is still in use` };
}

// With run.ports, which port each app got when it started.
function stateFile() { return path.join(path.dirname(u.configFile()), 'run-state.json'); }
function readState() { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')) || {}; } catch { return {}; } }
function writeState(s) {
  try { fs.mkdirSync(path.dirname(stateFile()), { recursive: true }); fs.writeFileSync(stateFile(), JSON.stringify(s, null, 2) + '\n'); } catch { /* not critical */ }
}
const portOf = (app, cfg, state) => (cfg.ports.length ? Number(state[app.name]) || 0 : app.port);
const withPort = (text, port) => String(text).split('{PORT}').join(String(port));

async function stopApps(opts, names) {
  const cfg = runConfig(opts);
  const state = readState();
  const chosen = cfg.apps.filter((a) => !names || !names.length || names.includes(a.name));
  const out = [];
  for (const a of chosen) {
    const port = portOf(a, cfg, state);
    if (cfg.ports.length) delete state[a.name];
    if (!port || !(await listening(port))) continue;
    out.push({ name: a.name, ...(await stopPort(port)) });
  }
  if (cfg.ports.length) writeState(state);
  return out;
}

async function appStatus(opts) {
  const cfg = runConfig(opts);
  const state = readState();
  return u.pool(cfg.apps, 8, async (a) => {
    const port = portOf(a, cfg, state);
    const running = port ? await listening(port) : (cfg.ports.length ? false : null);
    return { name: a.name, repo: a.repo, url: port ? withPort(a.url, port) : (cfg.ports.length ? '' : a.url), port, running, appWindow: cfg.openAs === 'app' };
  });
}

// The clones and their apps, without touching any branch: to start apps on what is checked out now.
async function appRows(opts) {
  const cfg = runConfig(opts);
  const list = await clones(opts, cfg);
  return { cfg, rows: list.map((c) => ({ ...c, changed: false, ok: true, apps: appsOf(c, cfg).map((a) => a.name) })) };
}

// Starts the named apps on the branches that are checked out now.
async function startNamed(opts, names, log) {
  const { cfg, rows } = await appRows(opts);
  return startApps(rows, cfg, names && names.length ? names : true, log);
}

// Decides which apps to start and starts them. rows come from prepare() or appRows().
// choice: true = every app; a list of names = those apps; otherwise the apps of the changed repositories.
async function startApps(rows, cfg, choice, log = () => {}) {
  const results = [];
  const changedRows = rows.filter((r) => r.changed && r.ok);
  const named = Array.isArray(choice) && choice.length ? choice : null;
  const taken = new Set(); // ports given out in this call: the apps take a few seconds to listen
  for (const app of cfg.apps) {
    const wanted = choice === true || (named ? named.includes(app.name) : changedRows.some((r) => r.apps.includes(app.name)));
    if (!wanted) continue;
    const row = rows.find((r) => r.apps.includes(app.name));
    const dir = app.dir || (row && row.dir);
    if (!dir || !fs.existsSync(dir)) { results.push({ name: app.name, error: 'folder not found' }); continue; }
    const bad = blocked(app, cfg);
    if (bad) { results.push({ name: app.name, error: `blocked: points to ${bad}` }); continue; }
    // An app still running from an earlier issue is restarted, so its settings and dependencies are fresh.
    let restarted = false;
    const state = readState();
    let port = portOf(app, cfg, state);
    if (port && (await listening(port))) {
      log(`${app.name}: stopping the copy that was running...`);
      const st = await stopPort(port);
      if (!st.ok) { results.push({ name: app.name, url: withPort(app.url, port), warning: `${st.error}; close the old window and try again` }); continue; }
      restarted = true;
    } else if (cfg.ports.length) {
      // A free port from run.ports; when all are taken, the caller decides which app to stop.
      port = 0;
      for (const p of cfg.ports) {
        if (!taken.has(p) && !(await listening(p))) { port = p; break; }
      }
      if (!port) {
        const busy = cfg.apps.filter((a) => a.name !== app.name && cfg.ports.includes(Number(state[a.name]))).map((a) => a.name);
        results.push({ name: app.name, noPort: true, busy, error: `no free port (${cfg.ports.join(', ')}); stop one of: ${busy.join(', ') || 'the programs on those ports'}` });
        continue;
      }
    }
    log(`${app.name}: installing dependencies if needed...`);
    const inst = await install(app, dir);
    if (inst.ok === false) { results.push({ name: app.name, error: inst.error }); continue; }
    const real = port ? { ...app, port, command: withPort(app.command, port), url: withPort(app.url, port),
      env: Object.fromEntries(Object.entries(app.env).map(([k, v]) => [k, withPort(v, port)])) } : app;
    if (cfg.ports.length) {
      const s = readState();
      for (const k of Object.keys(s)) if (Number(s[k]) === port) delete s[k];
      s[app.name] = port;
      writeState(s);
    }
    if (port) taken.add(port);
    const how = startApp(real, dir, cfg);
    results.push({ name: app.name, url: real.url, port, installed: Boolean(inst.installed), restarted, ...how });
  }
  return results;
}

// ---------- terminal ----------

function printStarted(started) {
  console.log('');
  for (const s of started) {
    if (s.error) console.log(`  ${s.name.padEnd(20)} ${u.color.red(s.error)}`);
    else if (s.warning) console.log(`  ${s.name.padEnd(20)} ${u.color.yellow(s.warning)}`);
    else console.log(`  ${s.name.padEnd(20)} ${u.color.green(s.url || 'started')}${s.restarted ? u.color.gray(' (restarted)') : ''}${s.log ? u.color.gray('  log: ' + s.log) : ''}`);
  }
}

async function main(argv) {
  const { opts, positional } = u.parseArgs(argv, check.commonSpec({ string: { base: '', apps: '', up: '', log: '', set: '', open: '' }, boolean: ['all', 'noStart', 'reset', 'status', 'stop', 'vars'] }));
  if (opts.help) { console.log(HELP); return 0; }

  const names = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (opts.open) {
    try {
      const r = await openAsApp(opts, opts.open, { start: true });
      console.log(`Opened ${r.url}`);
      return 0;
    } catch (err) {
      console.error(err.message);
      // Started from an icon there is no terminal to read the error: show it in a message box.
      if (process.platform === 'win32' && !process.stdout.isTTY) {
        const ps = 'Add-Type -AssemblyName PresentationFramework; [System.Windows.MessageBox]::Show($env:GPR_MSG, "gitflow-pr") | Out-Null';
        await u.exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { env: { ...process.env, GPR_MSG: err.message } });
      }
      return 1;
    }
  }
  if (opts.set) {
    const values = {};
    for (const pair of String(opts.set).split(',')) {
      const i = pair.indexOf('=');
      if (i > 0) values[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
    }
    const res = setVars(opts, values);
    console.log(res.changed.length ? `Saved ${res.changed.join(', ')}. Restart these apps to use it: ${res.apps.join(', ') || '(none)'}` : 'Nothing changed.');
  }
  if (opts.vars || opts.set) {
    const info = varsInfo(opts);
    const keys = Object.keys(info.vars);
    if (!keys.length) console.log('No shared values. Add them in run.vars of the config file (see the README).');
    for (const k of keys) console.log(`  ${k} = ${info.vars[k]}   ${u.color.gray('(' + (info.usedBy[k].join(', ') || 'no app') + ')')}`);
    for (const [p, v] of Object.entries(info.presets)) console.log(u.color.gray(`  preset ${p}: ${Object.entries(v).map(([k, x]) => k + '=' + x).join(', ')}`));
    return 0;
  }
  if (opts.up) {
    const started = await startNamed(opts, names(opts.up), (m) => console.log(u.color.gray(`  ${m}`)));
    printStarted(started);
    return started.some((x) => x.error) ? 1 : 0;
  }

  if (opts.log) {
    const l = readLog(opts, opts.log);
    console.log(u.color.gray(l.file));
    console.log(l.lines.join('\n'));
    return 0;
  }

  if (opts.stop) {
    const done = await stopApps(opts, positional);
    if (!done.length) console.log('No app was running.');
    for (const d of done) console.log(`  ${d.name.padEnd(20)} ${d.ok ? u.color.green('stopped') : u.color.red(d.error)}`);
    return done.every((d) => d.ok) ? 0 : 1;
  }

  if (opts.status) {
    const st = await appStatus(opts);
    if (!st.length) console.log(u.color.yellow('No apps in the config (run.apps). See the README.'));
    for (const a of st) console.log(`  ${a.name.padEnd(20)} ${String(a.url || '').padEnd(28)} ${a.running == null ? '' : a.running ? u.color.green('running') : u.color.gray('stopped')}`);
    return 0;
  }

  const query = opts.reset ? '' : positional[0];
  if (!query && !opts.reset) { console.log(HELP); return 1; }

  const { rows, base, cfg } = await prepare(query, opts);
  console.log('');
  for (const r of rows) {
    const label = r.name.padEnd(24);
    if (!r.ok) console.log(`  ${label} ${u.color.red(r.error)}`);
    else if (r.changed) console.log(`  ${label} ${u.color.green(r.branch)} ${u.color.gray(r.sha)}${r.others.length ? u.color.yellow('  (also: ' + r.others.join(', ') + ')') : ''}`);
    else console.log(`  ${label} ${u.color.gray(base + ' ' + r.sha)}`);
    if (r.fetchFailed) console.log(u.color.yellow(`  ${''.padEnd(24)} fetch failed, using what was already downloaded`));
  }
  if (opts.reset) { console.log(`\nEvery clone is on ${base}.`); return rows.every((r) => r.ok) ? 0 : 1; }

  const changed = rows.filter((r) => r.changed);
  if (!changed.length) { console.log(u.color.red(`\nNo clone has a branch for ${query}.`)); return 1; }
  const noApp = changed.filter((r) => !r.apps.length);
  if (noApp.length) console.log(u.color.yellow(`\nChanged without an app in the config: ${noApp.map((r) => r.name).join(', ')}. The apps use the servers set in their env.`));
  if (opts.noStart) { console.log('\nBranches switched. Nothing started (--no-start).'); return 0; }

  const choice = opts.all ? true : names(opts.apps);
  const started = await startApps(rows, cfg, choice, (m) => console.log(u.color.gray(`  ${m}`)));
  if (!started.length) { console.log(u.color.yellow('\nNo app to start for this change. Use --all to start every app.')); return 0; }
  printStarted(started);
  console.log(u.color.gray(`\nStop the apps: gpr run --stop (or close their windows). Back to ${base}: gpr run --reset`));
  return 0;
}

// Opens an app in a browser window of its own (--app), with no address bar, like an installed app.
// start: true starts it first when it is not running (used by the app icons of "gpr shortcut --app").
async function openAsApp(opts, name, { start = false } = {}) {
  const cfg = runConfig(opts);
  const app = cfg.apps.find((a) => a.name.toLowerCase() === String(name).toLowerCase());
  if (!app) throw new Error(`No app named ${name}. Apps: ${cfg.apps.map((a) => a.name).join(', ')}`);
  let status = (await appStatus(opts)).find((a) => a.name === app.name);
  if (!status || !status.running || !status.url) {
    if (!start) throw new Error(`${app.name} is not running`);
    const [res] = await startNamed(opts, [app.name]);
    if (!res || res.error || res.warning) throw new Error(`${app.name}: ${(res && (res.error || res.warning)) || 'could not start'}`);
    const port = res.port || app.port;
    for (let i = 0; i < 240 && port && !(await listening(port)); i++) await new Promise((r) => setTimeout(r, 500));
    status = (await appStatus(opts)).find((a) => a.name === app.name);
    if (!status || !status.running) throw new Error(`${app.name} did not start in 2 minutes. See its log: gpr run --log "${app.name}"`);
  }
  const args = [`--app=${status.url}`];
  if (/^\d+,\d+$/.test(app.window)) args.push(`--window-size=${app.window}`);
  let child;
  if (process.platform === 'win32') {
    child = spawn('cmd.exe', ['/d', '/c', 'start', '""', cfg.browser || 'msedge', ...args], { detached: true, stdio: 'ignore', windowsHide: true });
  } else if (process.platform === 'darwin') {
    child = spawn('open', ['-na', cfg.browser || 'Google Chrome', '--args', ...args], { detached: true, stdio: 'ignore' });
  } else {
    child = spawn(cfg.browser || 'google-chrome', args, { detached: true, stdio: 'ignore' });
  }
  child.on('error', () => { /* reported by the browser not opening */ });
  child.unref();
  return { ok: true, url: status.url };
}

module.exports = { openAsApp, main, HELP, runConfig, prepare, startApps, startNamed, appStatus, stopApps, readLog, varsInfo, setVars };
