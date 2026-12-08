'use strict';
const u = require('./util');
const i18n = require('./i18n');

const HELP = `Usage: gpr sync [options]

Shows, in every repository, the commits that are in main but not in develop
(for example a hotfix that was never merged back), and whether a pull request
from main to develop is already open. Read-only: it never changes anything.

Options:
  --path <folder>        folder with your clones   (env GITFLOW_PR_PATH, default: current folder)
  --develop <branch>     integration branch        (env GITFLOW_PR_DEVELOP, default: develop)
  --main <branch>        production branch         (env GITFLOW_PR_MAIN, default: main)
  --key-pattern <regex>  issue keys in commits     (env GITFLOW_PR_KEY_PATTERN, default: Jira style ABC-123)
  --jira-url <url>       link issue keys to Jira   (env GITFLOW_PR_JIRA_URL, optional)
  --parallel <n>         repositories at once      (default: 8)
  -h, --help             show this help`;

const DEFAULT_KEY_PATTERN = '\\b(?!(?:UTF|SHA|ISO|RFC|CVE|TLS|HTTP|ES|X)-)[A-Z][A-Z0-9]+-\\d+\\b';

function syncOptions(opts = {}) {
  const env = process.env;
  return {
    ...opts,
    develop: opts.develop || env.GITFLOW_PR_DEVELOP || 'develop',
    main: opts.main || env.GITFLOW_PR_MAIN || 'main',
    keyPattern: opts.keyPattern || env.GITFLOW_PR_KEY_PATTERN || DEFAULT_KEY_PATTERN,
    parallel: opts.parallel || 8,
  };
}

// Commits in main that develop does not have, for one repository.
async function inspect(repo, opts, keyRe) {
  const full = repo.full;
  const r = { name: repo.name, full, ahead: 0, commits: [], keys: [], prs: [], error: null };
  const [cmp, prs] = await Promise.all([
    u.ghJson(['api', `repos/${full}/compare/${opts.develop}...${opts.main}`, '--jq',
      '{ahead: .ahead_by, commits: [.commits[] | {sha: .sha, url: .html_url, msg: (.commit.message | split("\\n")[0]), author: .commit.author.name, date: .commit.author.date, merge: ((.parents | length) > 1)}]}']),
    u.ghJson(['pr', 'list', '-R', full, '--base', opts.develop, '--state', 'open', '--json', 'number,url,headRefName,title']),
  ]);
  if (!cmp) {
    r.errorMsg = i18n.msg('syncCantCompare', { main: opts.main, develop: opts.develop });
    r.error = i18n.say('en', r.errorMsg);
    return r;
  }
  r.ahead = Number(cmp.ahead) || 0;
  // Newest first.
  r.commits = (Array.isArray(cmp.commits) ? cmp.commits : []).slice().reverse();
  const keys = new Set();
  for (const c of r.commits) {
    c.keys = [...new Set(String(c.msg).match(keyRe) || [])];
    c.keys.forEach((k) => keys.add(k));
  }
  r.keys = [...keys].sort();
  // Pull requests that bring main (or a hotfix) back into develop.
  r.prs = (Array.isArray(prs) ? prs : [])
    .filter((p) => p && (p.headRefName === opts.main || /^hotfix\//.test(p.headRefName || '')))
    .map((p) => ({ number: p.number, url: p.url, head: p.headRefName, title: p.title }));
  r.compareUrl = `https://github.com/${full}/compare/${encodeURIComponent(opts.develop)}...${encodeURIComponent(opts.main)}?expand=1`;
  return r;
}

async function checkSync(repos, opts) {
  let keyRe;
  try { keyRe = new RegExp(opts.keyPattern, 'g'); } catch (e) { throw new Error(`Invalid key pattern: ${e.message}`); }
  const started = Date.now();
  const rows = (await u.pool(repos, opts.parallel, (repo) => inspect(repo, opts, keyRe)))
    .map((r, i) => (r && r.name ? r : {
      name: repos[i].name, full: repos[i].full, ahead: 0, commits: [], keys: [], prs: [],
      error: (r && r.error) || 'failed', errorMsg: i18n.msg('detFailed'),
    }));
  // Repositories that need attention first.
  rows.sort((a, b) => (Boolean(b.ahead) - Boolean(a.ahead)) || a.name.localeCompare(b.name));
  return {
    develop: opts.develop,
    main: opts.main,
    rows,
    pending: rows.filter((r) => r.ahead > 0).length,
    seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
  };
}

const short = (d) => (d ? String(d).slice(0, 10) : '');

async function main(argv) {
  const env = process.env;
  const parsed = u.parseArgs(argv, {
    string: {
      path: env.GITFLOW_PR_PATH || process.cwd(),
      develop: '',
      main: '',
      keyPattern: '',
      jiraUrl: env.GITFLOW_PR_JIRA_URL || '',
    },
    number: { parallel: 8 },
    boolean: [],
  });
  const opts = syncOptions(parsed.opts);
  if (opts.help) { console.log(HELP); return 0; }

  await u.preflight();
  const { base, repos } = await u.listRepos(opts);
  if (repos.length === 0) {
    throw new Error(`No repositories to work with in ${base}. Choose them in the Repositories tab of gpr ui (or with gpr repos --set owner/name,...), or run it from the folder that holds your clones (--path / GITFLOW_PR_PATH).`);
  }
  console.log(`\nChecking ${repos.length} repositories: commits in ${opts.main} that are not in ${opts.develop}...\n`);
  const res = await checkSync(repos, opts);
  const check = require('./check');
  const key = (k) => { const h = check.jiraHref(opts, k); return h ? u.link(k, h) : k; };

  for (const r of res.rows) {
    if (r.error) { console.log(u.color.red(`  ${r.name.padEnd(24)} error: ${r.error}`)); continue; }
    if (!r.ahead) { console.log(u.color.green(`  ${r.name.padEnd(24)} up to date`)); continue; }
    const pr = r.prs.length
      ? r.prs.map((p) => u.link(`#${p.number}`, p.url) + ` (${p.head})`).join(', ')
      : u.color.red('no PR back to ' + opts.develop);
    console.log(u.color.yellow(`  ${r.name.padEnd(24)} ${r.ahead} commit(s) not in ${opts.develop}`) + `  ${pr}`);
    for (const c of r.commits) {
      const line = `      ${u.link(c.sha.slice(0, 7), c.url)} ${short(c.date)} ${c.author}: ${c.msg}`;
      console.log(c.merge ? u.color.gray(line) : line);
    }
    if (r.commits.length < r.ahead) console.log(u.color.gray(`      ... and ${r.ahead - r.commits.length} more`));
    if (r.keys.length) console.log(u.color.gray(`      Issue keys: `) + r.keys.map(key).join(', '));
    if (!r.prs.length) console.log(u.color.gray(`      Open a PR: ${r.compareUrl}`));
  }
  console.log(u.color.gray(`\n  ${res.pending} of ${res.rows.length} repositories have commits in ${opts.main} that are not in ${opts.develop} · ${res.seconds} s`));
  return 0;
}

module.exports = { main, HELP, syncOptions, checkSync };
