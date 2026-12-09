'use strict';

const { execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

// ---------- process helpers ----------

function exec(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer: 64 * 1024 * 1024, windowsHide: true, ...opts }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        missing: Boolean(err && err.code === 'ENOENT'),
        stdout: stdout ? String(stdout) : '',
        stderr: stderr ? String(stderr) : '',
      });
    });
  });
}

async function ghJson(args) {
  const r = await exec('gh', args);
  if (!r.ok || !r.stdout.trim()) return null;
  try {
    return JSON.parse(r.stdout);
  } catch {
    return null;
  }
}

async function ghOk(args) {
  return (await exec('gh', args)).ok;
}

// Runs fn over items with at most `limit` running at once. Keeps the order.
async function pool(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = await fn(items[i], i);
      } catch (e) {
        results[i] = { error: e && e.message ? e.message : String(e) };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

// ---------- arguments ----------

// spec: { string: { name: default }, boolean: [names], number: { name: default } }
function parseArgs(argv, spec) {
  const opts = { help: false };
  for (const [k, v] of Object.entries(spec.string || {})) opts[k] = v;
  for (const [k, v] of Object.entries(spec.number || {})) opts[k] = v;
  for (const k of spec.boolean || []) opts[k] = false;
  const positional = [];
  const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { opts.help = true; continue; }
    if (!a.startsWith('--')) { positional.push(a); continue; }
    let [name, value] = a.slice(2).split(/=(.*)/s);
    let key = camel(name);
    if (key.startsWith('no') && (spec.boolean || []).includes(key.charAt(2).toLowerCase() + key.slice(3)) && value === undefined) {
      opts[key.charAt(2).toLowerCase() + key.slice(3)] = false;
      continue;
    }
    if ((spec.boolean || []).includes(key)) {
      opts[key] = value === undefined ? true : !/^(false|0|no)$/i.test(value);
      continue;
    }
    const isString = spec.string && key in spec.string;
    const isNumber = spec.number && key in spec.number;
    if (!isString && !isNumber) throw new Error(`Unknown option: --${name}`);
    if (value === undefined) {
      value = argv[++i];
      if (value === undefined) throw new Error(`Missing value for --${name}`);
    }
    if (isNumber) {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 1) throw new Error(`--${name} must be a positive number`);
      opts[key] = Math.floor(n);
    } else {
      opts[key] = value;
    }
  }
  return { opts, positional };
}

// ---------- repositories ----------

function expandHome(p) {
  if (!p) return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function parseGithubRemote(url) {
  const m = /github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(url.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

async function findRepos(root) {
  const base = path.resolve(expandHome(root));
  if (!fs.existsSync(base)) throw new Error(`Folder not found: ${base}`);
  let dirs;
  if (fs.existsSync(path.join(base, '.git'))) {
    dirs = [base];
  } else {
    dirs = fs
      .readdirSync(base, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(base, d.name, '.git')))
      .map((d) => path.join(base, d.name));
  }
  const found = await pool(dirs, 16, async (dir) => {
    const r = await exec('git', ['-C', dir, 'remote', 'get-url', 'origin']);
    const full = r.ok ? parseGithubRemote(r.stdout) : null;
    return full ? { name: path.basename(dir), dir, full } : null;
  });
  return { base, repos: found.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)) };
}

// ---------- saved repository list ----------

// Where the settings live: %APPDATA%\gitflow-pr on Windows, ~/.config/gitflow-pr elsewhere.
function configFile() {
  const dir = process.platform === 'win32'
    ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'gitflow-pr')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'gitflow-pr');
  return path.join(process.env.GITFLOW_PR_CONFIG_DIR || dir, 'config.json');
}

function readConfig() {
  try { return JSON.parse(fs.readFileSync(configFile(), 'utf8')) || {}; } catch { return {}; }
}

function writeConfig(cfg) {
  const file = configFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
  return file;
}

const FULL_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

// "owner/a, owner/b" or an array -> clean list of owner/name.
function repoList(v) {
  const list = Array.isArray(v) ? v : String(v || '').split(/[\s,;]+/);
  return [...new Set(list.map((s) => String(s).trim()).filter((s) => FULL_NAME.test(s)))];
}

// Saves the repositories to work with (an empty list goes back to the local folder).
function saveRepoList(list) {
  const cfg = readConfig();
  const repos = repoList(list).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  if (repos.length) cfg.repos = repos; else delete cfg.repos;
  return { file: writeConfig(cfg), repos };
}

// The repositories to work with: GITFLOW_PR_REPOS, else the saved list, else the clones in the folder.
// Clones in the folder still give the "Local" column when they match a repository of the list.
async function listRepos(opts = {}) {
  const chosen = repoList(process.env.GITFLOW_PR_REPOS).length ? repoList(process.env.GITFLOW_PR_REPOS) : repoList(readConfig().repos);
  if (chosen.length) {
    let local = [];
    try { local = (await findRepos(opts.path || process.cwd())).repos; } catch { /* no folder is fine */ }
    const byFull = new Map(local.map((r) => [r.full.toLowerCase(), r]));
    const repos = chosen.map((full) => {
      const clone = byFull.get(full.toLowerCase());
      return { name: full.split('/')[1], full, dir: clone ? clone.dir : null };
    }).sort((a, b) => a.name.localeCompare(b.name));
    return { base: 'GitHub', source: process.env.GITFLOW_PR_REPOS ? 'env' : 'saved', repos };
  }
  const found = await findRepos(opts.path || process.cwd());
  return { ...found, source: 'folder' };
}

// Every repository the GitHub login can see (own, collaborator, organization member).
async function githubRepos() {
  const r = await exec('gh', ['api', 'user/repos?per_page=100&affiliation=owner,collaborator,organization_member&sort=pushed',
    '--paginate', '--jq', '.[] | {full: .full_name, private: .private, archived: .archived, pushed: .pushed_at}']);
  if (!r.ok) throw new Error((r.stderr || 'Could not list your GitHub repositories').trim());
  const out = [];
  for (const line of r.stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* skip */ }
  }
  return out.sort((a, b) => a.full.toLowerCase().localeCompare(b.full.toLowerCase()));
}

// ---------- environment checks ----------

async function preflight() {
  const git = await exec('git', ['--version']);
  if (git.missing) throw new Error('Git not found. Install it from https://git-scm.com');
  const gh = await exec('gh', ['--version']);
  if (gh.missing) throw new Error('GitHub CLI (gh) not found. Install it from https://cli.github.com');
  const auth = await exec('gh', ['auth', 'status']);
  if (!auth.ok) throw new Error('Log in to GitHub CLI first: gh auth login');
}

// ---------- output ----------

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const color = {
  green: paint('32'),
  red: paint('31'),
  yellow: paint('33'),
  cyan: paint('36'),
  gray: paint('90'),
  bold: paint('1'),
};

// Clickable text in terminals that support OSC 8 hyperlinks (Windows Terminal, ConEmu/Cmder,
// iTerm2, VS Code, GNOME Terminal...). Others just show the text. Set GITFLOW_PR_HYPERLINKS=0 to turn off.
const useLinks = process.stdout.isTTY && process.env.GITFLOW_PR_HYPERLINKS !== '0';
function link(text, url) {
  return useLinks && url ? `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\` : String(text);
}

function openInBrowser(file) {
  let cmd;
  let args;
  if (process.platform === 'win32') { cmd = 'explorer.exe'; args = [file]; }
  else if (process.platform === 'darwin') { cmd = 'open'; args = [file]; }
  else { cmd = 'xdg-open'; args = [file]; }
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => console.log(color.yellow(`Could not open a browser. Open this file: ${file}`)));
    child.unref();
  } catch {
    console.log(color.yellow(`Could not open a browser. Open this file: ${file}`));
  }
}

// Opens an address in a browser window of its own, with no address bar (Chromium --app).
function openApp(url, browser) {
  const args = [`--app=${url}`];
  let child;
  try {
    if (process.platform === 'win32') child = spawn('cmd.exe', ['/d', '/c', 'start', '""', browser || 'msedge', ...args], { detached: true, stdio: 'ignore', windowsHide: true });
    else if (process.platform === 'darwin') child = spawn('open', ['-na', browser || 'Google Chrome', '--args', ...args], { detached: true, stdio: 'ignore' });
    else child = spawn(browser || 'google-chrome', args, { detached: true, stdio: 'ignore' });
    child.on('error', () => openInBrowser(url));
    child.unref();
  } catch {
    openInBrowser(url);
  }
}

function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    let done = false;
    const finish = (answer) => {
      if (done) return;
      done = true;
      rl.close();
      resolve(answer);
    };
    rl.on('line', (line) => finish(line));
    rl.on('close', () => finish(''));
    process.stdout.write(question);
  });
}

// The app icon as an inline favicon, so every page (server or file) shows it.
const FAVICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect x="8" y="8" width="240" height="240" rx="56" fill="#0052cc"/><g fill="none" stroke="#fff" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"><path d="M92 62V194"/><path d="M92 160L164 120V70"/></g><g fill="#0052cc" stroke="#fff" stroke-width="16"><circle cx="92" cy="62" r="24"/><circle cx="92" cy="194" r="24"/><circle cx="164" cy="70" r="24"/></g></svg>';
const FAVICON_TAG = `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}">`;

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

module.exports = {
  exec,
  ghJson,
  ghOk,
  pool,
  parseArgs,
  findRepos,
  listRepos,
  githubRepos,
  saveRepoList,
  readConfig,
  writeConfig,
  configFile,
  repoList,
  parseGithubRemote,
  preflight,
  color,
  link,
  openInBrowser,
  openUrl: openInBrowser,
  openApp,
  FAVICON_SVG,
  ask,
  escapeHtml,
  expandHome,
  FAVICON_TAG,
};
