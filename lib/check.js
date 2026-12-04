'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const u = require('./util');

const HELP = `Usage: gitflow-pr check <ISSUE-KEY | branch> [options]
       branch-check <ISSUE-KEY | branch> [options]

Finds the branch for an issue in every repository and opens an HTML report
with pull requests, reviews and whether it is already in develop. Read-only.

  ABC-123                 looks for <prefix>/ABC-123-* (prefixes below)
  feature/ABC-123-login   looks for that exact branch
  (nothing)               keeps asking for keys

Options:
  --path <folder>       folder with your clones   (env GITFLOW_PR_PATH, default: current folder)
  --develop <branch>    integration branch        (env GITFLOW_PR_DEVELOP, default: develop)
  --prefixes <list>     branch prefixes           (env GITFLOW_PR_PREFIXES, default: feature,bugfix,fix,hotfix)
  --parallel <n>        repositories at once      (default: 8)
  --no-open             do not open the browser, just print the report path
  -h, --help            show this help`;

const KEY_RE = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

async function findBranches(full, query, prefixes) {
  const found = [];
  if (KEY_RE.test(query)) {
    const key = query.toUpperCase();
    const lists = await Promise.all(
      prefixes.map((p) => u.ghJson(['api', `repos/${full}/git/matching-refs/heads/${p}/${key}-`]))
    );
    for (const refs of lists) {
      for (const r of Array.isArray(refs) ? refs : []) {
        if (r && r.ref) found.push({ name: r.ref.slice('refs/heads/'.length), sha: r.object.sha });
      }
    }
  } else {
    const refs = await u.ghJson(['api', `repos/${full}/git/matching-refs/heads/${query}`]);
    for (const r of Array.isArray(refs) ? refs : []) {
      if (r && r.ref === `refs/heads/${query}`) found.push({ name: query, sha: r.object.sha });
    }
  }
  return found;
}

const pill = (text, cls) => `<span class="pill ${cls}">${u.escapeHtml(text)}</span>`;

function fmtDate(d) {
  if (!d) return '';
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return String(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
}

async function inspectRepo(repo, query, opts) {
  const e = u.escapeHtml;
  const [localRes, branches] = await Promise.all([
    u.exec('git', ['-C', repo.dir, 'rev-parse', '--abbrev-ref', 'HEAD']),
    findBranches(repo.full, query, opts.prefixList),
  ]);
  const local = localRes.ok ? localRes.stdout.trim() : '';
  const repoCell = `<td><strong>${e(repo.name)}</strong><div class="sub">${e(repo.full)}</div></td>`;

  if (branches.length === 0) {
    return {
      has: false,
      names: [],
      rows: [`<tr class="empty">${repoCell}<td colspan="5">no branch</td><td class="sub">${e(local)}</td></tr>`],
    };
  }

  const rows = [];
  for (const b of branches) {
    const [commit, cmp, prs] = await Promise.all([
      u.ghJson(['api', `repos/${repo.full}/commits/${b.sha}`, '--jq',
        '{date: .commit.committer.date, author: .commit.author.name, msg: (.commit.message | split("\\n")[0])}']),
      u.ghJson(['api', `repos/${repo.full}/compare/${opts.develop}...${b.name}`, '--jq',
        '{ahead: .ahead_by, behind: .behind_by}']),
      u.ghJson(['pr', 'list', '-R', repo.full, '--head', b.name, '--state', 'all',
        '--json', 'number,url,state,baseRefName,isDraft,reviewDecision,latestReviews']),
    ]);

    let last = `<span class="mono">${e(b.sha.slice(0, 7))}</span>`;
    if (commit) last += ` · ${e(fmtDate(commit.date))}<div class="sub">${e(commit.author)}: ${e(commit.msg)}</div>`;

    let inDev;
    if (!cmp) inDev = pill(`no ${opts.develop}`, 'gray');
    else if (Number(cmp.ahead) === 0) inDev = pill(`in ${opts.develop}`, 'green');
    else inDev = pill(`${cmp.ahead} commit(s) not in ${opts.develop}`, 'yellow') + `<div class="sub">${e(cmp.behind)} behind</div>`;

    let prHtml = '';
    let revHtml = '';
    const list = (Array.isArray(prs) ? prs : []).filter((p) => p && p.number);
    if (list.length === 0) {
      prHtml = pill('no PR', 'red');
    } else {
      for (const pr of list) {
        let text = pr.state === 'OPEN' ? 'open' : pr.state === 'MERGED' ? 'merged' : 'closed';
        let cls = pr.state === 'OPEN' ? 'blue' : pr.state === 'MERGED' ? 'green' : 'gray';
        if (pr.isDraft) { text = 'draft'; cls = 'gray'; }
        prHtml += `<div><a href="${e(pr.url)}" target="_blank">#${pr.number}</a> → <strong>${e(pr.baseRefName)}</strong> ${pill(text, cls)}</div>`;

        const reviews = Array.isArray(pr.latestReviews) ? pr.latestReviews : [];
        const approved = reviews.filter((r) => r && r.state === 'APPROVED').map((r) => r.author && r.author.login).filter(Boolean);
        const changes = reviews.filter((r) => r && r.state === 'CHANGES_REQUESTED').map((r) => r.author && r.author.login).filter(Boolean);
        const revCls = pr.reviewDecision === 'APPROVED' ? 'green'
          : pr.reviewDecision === 'CHANGES_REQUESTED' ? 'red'
          : approved.length > 0 ? 'yellow' : 'red';
        revHtml += `<div>#${pr.number}: ${pill(`${approved.length} approval(s)`, revCls)}`;
        if (pr.reviewDecision === 'REVIEW_REQUIRED') revHtml += ' <span class="sub">more required</span>';
        if (approved.length) revHtml += `<div class="sub">${e(approved.join(', '))}</div>`;
        if (changes.length) revHtml += `<div class="sub alert">changes requested: ${e(changes.join(', '))}</div>`;
        revHtml += '</div>';
      }
    }

    const localMark = local === b.name ? pill('checked out', 'blue') : e(local);
    rows.push(`<tr>${repoCell}<td class="mono">${e(b.name)}</td><td>${last}</td><td>${prHtml}</td><td>${revHtml}</td><td>${inDev}</td><td class="sub">${localMark}</td></tr>`);
  }
  return { has: true, names: branches.map((b) => b.name), rows };
}

const CSS = `
body { font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif; margin: 24px; color: #172b4d; background: #fafbfc; }
h1 { font-size: 20px; margin: 0 0 4px; }
.meta { color: #6b778c; font-size: 13px; margin-bottom: 16px; }
table { border-collapse: collapse; width: 100%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.08); }
th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #ebecf0; vertical-align: top; font-size: 14px; }
th { background: #f4f5f7; font-size: 12px; text-transform: uppercase; letter-spacing: .03em; color: #5e6c84; }
tr.empty td { color: #97a0af; }
.sub { color: #6b778c; font-size: 12px; margin-top: 2px; }
.alert { color: #bf2600; }
.mono { font-family: Consolas, Menlo, monospace; font-size: 13px; }
.pill { display: inline-block; padding: 1px 8px; border-radius: 10px; font-size: 12px; font-weight: 600; }
.green { background: #e3fcef; color: #006644; } .blue { background: #deebff; color: #0747a6; }
.yellow { background: #fff0b3; color: #974f0c; } .red { background: #ffebe6; color: #bf2600; }
.gray { background: #f4f5f7; color: #5e6c84; }
.notice { background: #fffae6; border-left: 4px solid #ffab00; padding: 10px 12px; margin-bottom: 12px; font-size: 14px; }
a { color: #0052cc; text-decoration: none; } a:hover { text-decoration: underline; }`;

async function report(query, repos, opts) {
  const e = u.escapeHtml;
  const started = Date.now();
  const results = await u.pool(repos, opts.parallel, async (repo) => {
    const r = await inspectRepo(repo, query, opts);
    console.log(`  ${repo.name.padEnd(24)} ${r.has ? u.color.green('FOUND') : u.color.gray('-')}`);
    return r;
  });
  const secs = ((Date.now() - started) / 1000).toFixed(1);

  const rows = [];
  const names = new Set();
  let withBranch = 0;
  results.forEach((r, i) => {
    if (!r || r.error) {
      rows.push(`<tr class="empty"><td><strong>${e(repos[i].name)}</strong></td><td colspan="6">error: ${e(r && r.error)}</td></tr>`);
      return;
    }
    rows.push(...r.rows);
    r.names.forEach((n) => names.add(n));
    if (r.has) withBranch++;
  });

  let notice = '';
  if (names.size > 1) {
    notice += `<div class="notice"><strong>Heads up:</strong> the branch has different names across repositories: ${
      [...names].sort().map((n) => `<span class="mono">${e(n)}</span>`).join(', ')}.</div>`;
  }
  if (withBranch === 0) notice += `<div class="notice">No repository has a branch for <strong>${e(query)}</strong>.</div>`;

  const now = fmtDate(new Date().toISOString());
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Branch ${e(query)}</title><style>${CSS}</style></head><body>
<h1>Branch for ${e(query)}</h1>
<div class="meta">${withBranch} of ${repos.length} repositories have the branch · compared with <strong>${e(opts.develop)}</strong> · generated ${now} in ${secs} s</div>
${notice}
<table><thead><tr><th>Repository</th><th>Branch</th><th>Last commit</th><th>Pull request</th><th>Reviews</th><th>In ${e(opts.develop)}?</th><th>Local</th></tr></thead>
<tbody>${rows.join('')}</tbody></table></body></html>`;

  // Keep only the latest report in the temp folder
  const tmp = os.tmpdir();
  for (const f of fs.readdirSync(tmp)) {
    if (/^gitflow-pr-check-.*\.html$/.test(f)) {
      try { fs.unlinkSync(path.join(tmp, f)); } catch { /* ignore */ }
    }
  }
  const file = path.join(tmp, `gitflow-pr-check-${query.replace(/[^\w-]/g, '_')}.html`);
  fs.writeFileSync(file, html, 'utf8');
  if (!opts.noOpen) u.openInBrowser(file);
  console.log(`Done in ${secs} s. Report: ${file}`);
}

async function main(argv) {
  const env = process.env;
  const { opts, positional } = u.parseArgs(argv, {
    string: {
      path: env.GITFLOW_PR_PATH || process.cwd(),
      develop: env.GITFLOW_PR_DEVELOP || 'develop',
      prefixes: env.GITFLOW_PR_PREFIXES || 'feature,bugfix,fix,hotfix',
    },
    number: { parallel: 8 },
    boolean: ['noOpen'],
  });
  if (opts.help) { console.log(HELP); return 0; }
  if (positional.length > 1) throw new Error(`Expected one issue key or branch, got: ${positional.join(' ')}`);
  opts.prefixList = opts.prefixes.split(/[,;\s]+/).map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean);

  await u.preflight();
  const { base, repos } = await u.findRepos(opts.path);
  if (repos.length === 0) {
    throw new Error(`No GitHub repositories found in ${base}. Run it from the folder that holds your clones, or use --path / GITFLOW_PR_PATH.`);
  }
  console.log(`${repos.length} ${repos.length === 1 ? 'repository' : 'repositories'} in ${base}`);

  if (positional[0]) {
    await report(positional[0].trim(), repos, opts);
    return 0;
  }
  for (;;) {
    const q = (await u.ask('\nIssue key (e.g. ABC-123) or branch name. Empty to quit: ')).trim();
    if (!q) return 0;
    await report(q, repos, opts);
  }
}

module.exports = { main, HELP };
