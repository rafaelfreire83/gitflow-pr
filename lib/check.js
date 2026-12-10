'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const u = require('./util');
const i18n = require('./i18n');

const HELP = `Usage: gpr check <ISSUE-KEY | branch> [more keys or branches...] [options]

Finds the branch for each issue in every repository and shows a table with
pull requests, reviews and whether it is already in develop. Read-only.

  ABC-123                 looks for <prefix>/ABC-123-* (prefixes below)
  feature/ABC-123-login   looks for that exact branch
  ABC-1 ABC-2 feat/x      one table for each, in that order
  (nothing)               keeps asking for keys

Options:
  --path <folder>       folder with your clones   (env GITFLOW_PR_PATH, default: current folder)
  --develop <branch>    integration branch        (env GITFLOW_PR_DEVELOP, default: develop)
  --prefixes <list>     branch prefixes           (env GITFLOW_PR_PREFIXES, default: feature,bugfix,fix,hotfix)
  --jira-url <url>      link issue keys to Jira   (env GITFLOW_PR_JIRA_URL, optional)
  --parallel <n>        repositories at once      (default: 8)
  --web                 also open the report as a page in the browser
  -h, --help            show this help`;

const KEY_RE = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

// ---------- data ----------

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

function fmtDate(d) {
  if (!d) return '';
  const t = new Date(d);
  if (Number.isNaN(t.getTime())) return String(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
}

// Returns one row per branch found, or one empty row for the repository.
async function inspectRepo(repo, query, opts) {
  const [localRes, branches] = await Promise.all([
    repo.dir ? u.exec('git', ['-C', repo.dir, 'rev-parse', '--abbrev-ref', 'HEAD']) : Promise.resolve({ ok: false }),
    findBranches(repo.full, query, opts.prefixList),
  ]);
  const local = localRes.ok ? localRes.stdout.trim() : '';
  if (branches.length === 0) return [{ repo, branch: null, local }];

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
    const prList = (Array.isArray(prs) ? prs : []).filter((p) => p && p.number).map((pr) => {
      const reviews = Array.isArray(pr.latestReviews) ? pr.latestReviews : [];
      const who = (state) => reviews.filter((r) => r && r.state === state).map((r) => r.author && r.author.login).filter(Boolean);
      return {
        number: pr.number,
        url: pr.url,
        state: pr.isDraft ? 'draft' : pr.state === 'OPEN' ? 'open' : pr.state === 'MERGED' ? 'merged' : 'closed',
        base: pr.baseRefName,
        decision: pr.reviewDecision || '',
        approved: who('APPROVED'),
        changes: who('CHANGES_REQUESTED'),
      };
    });
    rows.push({
      repo,
      local,
      branch: b.name,
      sha: b.sha,
      commit: commit || null,
      cmp: cmp ? { ahead: Number(cmp.ahead) || 0, behind: Number(cmp.behind) || 0 } : null,
      prs: prList,
    });
  }
  return rows;
}

// ---------- terminal ----------

const ANSI_RE = /\x1b\[[0-9;]*m|\x1b\]8;;[^\x07\x1b]*(?:\x07|\x1b\\)/g;
const visible = (s) => String(s).replace(ANSI_RE, '');
const vlen = (s) => [...visible(s)].length;

function truncate(s, max) {
  const plain = visible(s);
  if ([...plain].length <= max) return s;
  return [...plain].slice(0, Math.max(1, max - 1)).join('') + '…';
}

function prText(pr) {
  const st = pr.state === 'open' ? u.color.cyan('open')
    : pr.state === 'merged' ? u.color.green('merged')
    : u.color.gray(pr.state);
  return `${u.link(`#${pr.number}`, pr.url)} → ${pr.base} ${st}`;
}

function reviewText(pr) {
  const n = pr.approved.length;
  let t = `#${pr.number}: ${n} approval${n === 1 ? '' : 's'}`;
  if (pr.decision === 'APPROVED') t = u.color.green(t);
  else if (pr.decision === 'CHANGES_REQUESTED' || n === 0) t = u.color.red(t);
  else t = u.color.yellow(t);
  if (pr.decision === 'REVIEW_REQUIRED') t += u.color.gray(', more required');
  if (pr.changes.length) t += u.color.red(`, changes: ${pr.changes.join(', ')}`);
  return t;
}

function toCells(row, opts) {
  if (!row.branch) {
    return [u.color.gray(row.repo.name), u.color.gray('no branch'), '', '', '', '', u.color.gray(row.local)];
  }
  const commit = row.commit
    ? `${row.sha.slice(0, 7)} ${fmtDate(row.commit.date)}`
    : row.sha.slice(0, 7);
  const pr = row.prs.length ? row.prs.map(prText).join(', ') : u.color.red('no PR');
  const rev = row.prs.length ? row.prs.map(reviewText).join('; ') : '';
  let dev;
  if (!row.cmp) dev = u.color.gray(`no ${opts.develop}`);
  else if (row.cmp.ahead === 0) dev = u.color.green(`in ${opts.develop}`);
  else dev = u.color.yellow(`${row.cmp.ahead} not in ${opts.develop}`) + u.color.gray(`, ${row.cmp.behind} behind`);
  const local = row.local === row.branch ? u.color.cyan('checked out') : row.local;
  return [u.color.bold(row.repo.name), row.branch, commit, pr, rev, dev, local];
}

function printTable(headers, rows) {
  const width = process.stdout.columns || 160;
  const widths = headers.map((h, i) => Math.max(vlen(h), ...rows.map((r) => vlen(r[i]))));
  // Shrink the widest columns until the table fits the terminal.
  const gap = 2;
  const total = () => widths.reduce((a, b) => a + b, 0) + gap * (widths.length - 1);
  const shrinkable = widths.map((_, i) => i).filter((i) => i > 0); // never shrink the repository name
  while (total() > width) {
    const i = shrinkable.reduce((best, c) => (widths[c] > widths[best] ? c : best), shrinkable[0]);
    if (widths[i] <= 12) break;
    widths[i]--;
  }
  const line = (cells, paint) => cells
    .map((c, i) => {
      const t = truncate(c, widths[i]);
      const out = paint ? paint(t) : t;
      return i === cells.length - 1 ? out : out + ' '.repeat(Math.max(0, widths[i] - vlen(t)) + gap);
    })
    .join('');
  console.log(line(headers, u.color.gray));
  for (const r of rows) console.log(line(r));
}

function printLinks(rows, opts) {
  const links = [];
  for (const row of rows) {
    if (!row.branch) continue;
    if (row.prs.length) {
      for (const pr of row.prs) links.push([row.repo.name, `PR #${pr.number}`, pr.url]);
    } else {
      links.push([row.repo.name, 'open a PR', `https://github.com/${row.repo.full}/compare/${opts.develop}...${encodeURI(row.branch)}?expand=1`]);
    }
  }
  if (!links.length) return;
  const w0 = Math.max(...links.map((l) => l[0].length));
  const w1 = Math.max(...links.map((l) => l[1].length));
  console.log(u.color.gray('\nLinks:'));
  for (const [repo, label, url] of links) console.log(`  ${repo.padEnd(w0)}  ${label.padEnd(w1)}  ${url}`);
}

// ---------- browser page ----------

const CSS = `
body { font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif; margin: 24px; color: #172b4d; background: #fafbfc; }
h1 { font-size: 20px; margin: 0 0 4px; }
.meta { color: #6b778c; font-size: 13px; margin-bottom: 16px; }
table { border-collapse: collapse; width: 100%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.08); }
th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #ebecf0; vertical-align: top; font-size: 14px; }
th { background: #f4f5f7; font-size: 12px; text-transform: uppercase; letter-spacing: .03em; color: #5e6c84; }
tr.empty td { color: #97a0af; }
a.jira { font-size: 13px; font-weight: normal; margin-left: 8px; }
.sub { color: #6b778c; font-size: 12px; margin-top: 2px; }
.alert { color: #bf2600; }
.mono { font-family: Consolas, Menlo, monospace; font-size: 13px; }
.pill { display: inline-block; padding: 1px 8px; border-radius: 10px; font-size: 12px; font-weight: 600; }
.green { background: #e3fcef; color: #006644; } .blue { background: #deebff; color: #0747a6; }
.yellow { background: #fff0b3; color: #974f0c; } .red { background: #ffebe6; color: #bf2600; }
.gray { background: #f4f5f7; color: #5e6c84; }
.notice { background: #fffae6; border-left: 4px solid #ffab00; padding: 10px 12px; margin-bottom: 12px; font-size: 14px; }
a { color: #0052cc; text-decoration: none; } a:hover { text-decoration: underline; }
details.section { background: #fff; border: 1px solid #ebecf0; border-radius: 6px; margin: 0 0 10px; box-shadow: 0 1px 2px rgba(0,0,0,.06); }
details.section > summary { cursor: pointer; padding: 12px 14px; list-style: none; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
details.section > summary::-webkit-details-marker { display: none; }
details.section > summary::before { content: "\\25B8"; color: #6b778c; display: inline-block; width: 14px; text-align: center; }
details.section[open] > summary::before { content: "\\25BE"; }
details.section > summary:hover { background: #f4f5f7; }
details.section .stitle { font-weight: 600; font-size: 16px; margin-right: 6px; }
details.section > .meta, details.section > .notice, details.section > .sub { margin: 0 14px 12px; }
details.section > table { box-shadow: none; border-top: 1px solid #ebecf0; }
.acc-tools { margin: 0 0 10px; color: #97a0af; font-size: 13px; }
.acc-tools button { font: inherit; border: 0; background: none; color: #0052cc; cursor: pointer; padding: 0; }
${'' /* dark theme, on by default */}
html[data-theme="dark"] { color-scheme: dark; }
html[data-theme="dark"] body { color: #e6edf3; background: #0d1117; }
html[data-theme="dark"] .meta, html[data-theme="dark"] .sub { color: #8b949e; }
html[data-theme="dark"] table { background: #161b22; box-shadow: 0 0 0 1px #30363d; }
html[data-theme="dark"] th, html[data-theme="dark"] td { border-bottom-color: #30363d; }
html[data-theme="dark"] th { background: #1c2128; color: #8b949e; }
html[data-theme="dark"] tr.empty td { color: #6e7681; }
html[data-theme="dark"] .alert { color: #ff7b72; }
html[data-theme="dark"] .green { background: rgba(46,160,67,.18); color: #56d364; }
html[data-theme="dark"] .blue { background: rgba(56,139,253,.18); color: #79c0ff; }
html[data-theme="dark"] .yellow { background: rgba(187,128,9,.22); color: #e3b341; }
html[data-theme="dark"] .red { background: rgba(248,81,73,.18); color: #ff7b72; }
html[data-theme="dark"] .gray { background: rgba(110,118,129,.22); color: #9ea7b3; }
html[data-theme="dark"] .notice { background: rgba(187,128,9,.12); border-left-color: #d29922; }
html[data-theme="dark"] a, html[data-theme="dark"] .acc-tools button { color: #58a6ff; }
html[data-theme="dark"] details.section { background: #161b22; border-color: #30363d; box-shadow: none; }
html[data-theme="dark"] details.section > summary:hover { background: #1c2128; }
html[data-theme="dark"] details.section > table { box-shadow: none; border-top-color: #30363d; }`;

// HTML for one or more result sections (used by --web and by `gpr ui`).
function renderSections(sections, opts, lang = i18n.envLang()) {
  const e = u.escapeHtml;
  const T = (key, vars) => i18n.t(lang, key, vars);
  const pill = (text, cls) => `<span class="pill ${cls}">${e(text)}</span>`;
  const rowHtml = (row) => {
    const repoCell = `<td><strong>${e(row.repo.name)}</strong><div class="sub">${e(row.repo.full)}</div></td>`;
    if (!row.branch) return `<tr class="empty">${repoCell}<td colspan="5">${e(T('noBranch'))}</td><td class="sub">${e(row.local)}</td></tr>`;
    let last = `<span class="mono">${e(row.sha.slice(0, 7))}</span>`;
    if (row.commit) last += ` · ${e(fmtDate(row.commit.date))}<div class="sub">${e(row.commit.author)}: ${e(row.commit.msg)}</div>`;
    let pr = '';
    let rev = '';
    if (!row.prs.length) pr = pill(T('noPr'), 'red');
    for (const p of row.prs) {
      const cls = p.state === 'open' ? 'blue' : p.state === 'merged' ? 'green' : 'gray';
      pr += `<div><a href="${e(p.url)}" target="_blank">#${p.number}</a> → <strong>${e(p.base)}</strong> ${pill(T(`pr:${p.state}`), cls)}</div>`;
      const n = p.approved.length;
      const rc = p.decision === 'APPROVED' ? 'green' : p.decision === 'CHANGES_REQUESTED' || n === 0 ? 'red' : 'yellow';
      rev += `<div>#${p.number}: ${pill(T('approvals', { n }), rc)}`;
      if (p.decision === 'REVIEW_REQUIRED') rev += ` <span class="sub">${e(T('moreRequired'))}</span>`;
      if (n) rev += `<div class="sub">${e(p.approved.join(', '))}</div>`;
      if (p.changes.length) rev += `<div class="sub alert">${e(T('changesRequested', { who: p.changes.join(', ') }))}</div>`;
      rev += '</div>';
    }
    let dev;
    if (!row.cmp) dev = pill(T('noDev', { develop: opts.develop }), 'gray');
    else if (row.cmp.ahead === 0) dev = pill(T('inDev', { develop: opts.develop }), 'green');
    else dev = pill(T('notInDev', { n: row.cmp.ahead, develop: opts.develop }), 'yellow') + `<div class="sub">${e(T('behind', { n: row.cmp.behind }))}</div>`;
    const local = row.local === row.branch ? pill(T('checkedOut'), 'blue') : e(row.local);
    return `<tr>${repoCell}<td class="mono">${e(row.branch)}</td><td>${last}</td><td>${pr}</td><td>${rev}</td><td>${dev}</td><td class="sub">${local}</td></tr>`;
  };

  return sectionsBlocks(sections, opts, rowHtml, e, T).join('\n');
}

function sectionsBlocks(sections, opts, rowHtml, e, T) {
  const multi = sections.length > 1;
  const pill = (text, cls) => `<span class="pill ${cls}">${e(text)}</span>`;
  const blocks = sections.map((s) => {
    const href = jiraHref(opts, s.query);
    const jira = href ? ` <a class="jira" href="${e(href)}" target="_blank" rel="noopener" title="${e(T('jiraTitle', { k: s.query.toUpperCase() }))}">Jira ↗</a>` : '';
    const withRows = s.rows.filter((r) => !r.error && r.branch);
    // Only in gpr ui: opens the Run locally tab with this issue or branch filled in.
    const run = opts.runLink && withRows.length
      ? ` <a class="jira run-link" href="#run" data-run="${e(s.query)}" title="${e(T('runLinkTitle'))}">${e(T('runLinkText'))}</a>`
      : '';
    const without = s.rows.filter((r) => !r.error && !r.branch).map((r) => r.repo.name);
    const errors = s.rows.filter((r) => r.error);

    let notice = '';
    if (s.names.length > 1) {
      notice += `<div class="notice"><strong>${e(T('headsUp'))}</strong> ${e(T('namesDiffer'))} ${
        s.names.map((n) => `<span class="mono">${e(n)}</span>`).join(', ')}.</div>`;
    }
    let body = withRows.map(rowHtml).join('');
    if (without.length) body += `<tr class="empty"><td colspan="7">${e(T('noBranchIn', { list: without.join(', ') }))}</td></tr>`;
    for (const r of errors) body += `<tr class="empty"><td>${e(r.repo.name)}</td><td colspan="6" class="alert">${e(T('errorX', { e: r.error }))}</td></tr>`;
    const table = withRows.length || errors.length
      ? `<table><thead><tr><th>${e(T('thRepo'))}</th><th>${e(T('thBranch'))}</th><th>${e(T('thLastCommit'))}</th><th>${e(T('thPr'))}</th><th>${e(T('thReviews'))}</th><th>${e(T('thInDev', { develop: opts.develop }))}</th><th>${e(T('thLocal'))}</th></tr></thead><tbody>${body}</tbody></table>`
      : `<div class="sub">${e(T('noRepoHasBranch'))}</div>`;
    const summary = s.total !== undefined
      ? T('summary', { n: s.withBranch, total: s.total, develop: opts.develop, s: s.secs })
      : s.summary;

    if (!multi) {
      return `<h1>${e(s.title)}${jira}${run}</h1>\n<div class="meta">${e(summary)}</div>\n${notice}\n${table}`;
    }

    // Accordion header: the essentials at a glance.
    const prs = withRows.flatMap((r) => r.prs);
    const open = prs.filter((p) => p.state === 'open');
    const noPr = withRows.filter((r) => !r.prs.length).length;
    const unapproved = open.filter((p) => p.decision !== 'APPROVED').length;
    const notInDev = withRows.filter((r) => r.cmp && r.cmp.ahead > 0).length;
    const total = s.rows.length ? new Set(s.rows.map((r) => r.repo.name)).size : 0;
    const badges = [
      pill(`${s.withBranch}/${total} repos`, s.withBranch ? 'blue' : 'gray'),
      open.length ? pill(T('badgeOpen', { n: open.length }), 'blue') : '',
      noPr ? pill(T('badgeNoPr', { n: noPr }), 'red') : '',
      unapproved ? pill(T('badgeUnapproved', { n: unapproved }), 'yellow') : '',
      notInDev ? pill(T('badgeNotInDev', { n: notInDev, develop: opts.develop }), 'yellow') : '',
      s.names.length > 1 ? pill(T('badgeNames'), 'yellow') : '',
    ].filter(Boolean).join(' ');
    return `<details class="section"><summary><span class="stitle">${e(s.title)}</span>${jira}${run} ${badges}</summary>
<div class="meta">${e(summary)}</div>
${notice}
${table}
</details>`;
  });

  if (multi) {
    blocks.unshift(`<div class="acc-tools"><button type="button" onclick="document.querySelectorAll('details.section').forEach(function(d){d.open=true})">${e(T('expandAll'))}</button> · <button type="button" onclick="document.querySelectorAll('details.section').forEach(function(d){d.open=false})">${e(T('collapseAll'))}</button></div>`);
  }
  return blocks;
}

// A whole page that works on its own (no server): used by --web and by the Download button of gpr ui.
function pageHtml(sections, opts, lang = i18n.envLang(), extra = {}) {
  const e = u.escapeHtml;
  const label = sections.map((s) => s.query).join(', ');
  const theme = extra.theme || (process.env.GITFLOW_PR_THEME === 'light' ? 'light' : 'dark');
  const stamp = extra.generatedAt
    ? `<div class="meta generated">${e(i18n.t(lang, 'generatedAt', { when: fmtDate(extra.generatedAt) }))}</div>\n`
    : '';
  return `<!DOCTYPE html><html lang="${lang === 'pt' ? 'pt-BR' : 'en'}" data-theme="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${e(label)} · gitflow-pr</title>${u.FAVICON_TAG}<style>${CSS}
h1:not(:first-child) { margin-top: 32px; }
.generated { margin-bottom: 16px; }</style></head><body>
${stamp}${renderSections(sections, { ...opts, runLink: false }, lang)}
</body></html>`;
}

// The result as a message for a chat, one block per repository:
// rich text (a list with links, for Teams, Outlook, Slack) and plain text (for WhatsApp, which makes the URLs clickable).
function shareText(sections, opts, lang = i18n.envLang()) {
  const e = u.escapeHtml;
  const T = (key, vars) => i18n.t(lang, key, vars);
  const plural = (n, one, many, none) => (n === 0 && none ? T(none) : T(n === 1 ? one : many, { n }));
  const PR_ICON = { open: '🔵', merged: '🟢', closed: '⚫', draft: '⚪' };
  const lines = [];
  const html = [];
  sections.forEach((s, i) => {
    if (i) { lines.push('', '———', ''); html.push('<hr>'); }
    const href = jiraHref(opts, s.query);
    const withRows = s.rows.filter((r) => !r.error && r.branch);
    const without = s.rows.filter((r) => !r.error && !r.branch).map((r) => r.repo.name);
    const errors = s.rows.filter((r) => r.error);
    const branch = s.names.length === 1 && s.names[0] !== s.query ? s.names[0] : '';

    lines.push(`*${s.query}*${branch ? ` · ${branch}` : ''}`);
    if (href) lines.push(`🔗 Jira: ${href}`);
    html.push(`<p><b>${e(s.query)}</b>${branch ? ` · <code>${e(branch)}</code>` : ''}${href ? ` · <a href="${e(href)}">Jira</a>` : ''}</p>`);
    if (s.names.length > 1) {
      const msg = `${T('headsUp')} ${T('namesDiffer')} ${s.names.join(', ')}`;
      lines.push(`⚠️ ${msg}`);
      html.push(`<p>⚠️ ${e(msg)}</p>`);
    }
    if (!withRows.length && !errors.length) {
      lines.push('', T('noRepoHasBranch'));
      html.push(`<p>${e(T('noRepoHasBranch'))}</p>`);
      return;
    }

    const items = [];
    for (const row of withRows) {
      lines.push('', `*${row.repo.name}*${s.names.length > 1 ? ` (${row.branch})` : ''}`);
      const parts = [];
      if (!row.prs.length) {
        lines.push(`🔴 ${T('noPr')}`);
        parts.push(e(T('noPr')));
      }
      for (const p of row.prs) {
        const info = [T(`pr:${p.state}`), plural(p.approved.length, 'shareApproval1', 'shareApprovalN', 'shareApproval0')];
        if (p.changes.length) info.push(T('changesRequested', { who: p.changes.join(', ') }));
        lines.push(`${PR_ICON[p.state] || '🔵'} PR #${p.number} → ${p.base} · ${info.join(' · ')}`);
        lines.push(p.url);
        parts.push(`<a href="${e(p.url)}">PR #${p.number}</a> → ${e(p.base)} · ${e(info.join(' · '))}`);
      }
      let dev;
      if (!row.cmp) dev = `⚪ ${T('noDev', { develop: opts.develop })}`;
      else if (row.cmp.ahead === 0) dev = `🟢 ${T('inDev', { develop: opts.develop })}`;
      else dev = `🟡 ${plural(row.cmp.ahead, 'shareOut1', 'shareOutN')}`.replace('{develop}', opts.develop);
      lines.push(dev);
      parts.push(e(dev.replace(/^\S+ /, '')));
      items.push(`<li><b>${e(row.repo.name)}</b>${s.names.length > 1 ? ` (<code>${e(row.branch)}</code>)` : ''}: ${parts.join(' · ')}</li>`);
    }
    for (const r of errors) {
      lines.push('', `❗ *${r.repo.name}*: ${T('errorX', { e: r.error })}`);
      items.push(`<li><b>${e(r.repo.name)}</b>: ${e(T('errorX', { e: r.error }))}</li>`);
    }
    html.push(`<ul>${items.join('')}</ul>`);
    if (without.length) {
      lines.push('', `⚪ ${T('noBranchIn', { list: without.join(', ') })}`);
      html.push(`<p>${e(T('noBranchIn', { list: without.join(', ') }))}</p>`);
    }
  });
  return { text: lines.join('\n'), html: html.join('\n') };
}

function writeHtml(sections, opts) {
  const label = sections.map((s) => s.query).join(', ');
  const html = pageHtml(sections, opts);

  const tmp = os.tmpdir();
  for (const f of fs.readdirSync(tmp)) {
    if (/^gitflow-pr-check-.*\.html$/.test(f)) {
      try { fs.unlinkSync(path.join(tmp, f)); } catch { /* ignore */ }
    }
  }
  const file = path.join(tmp, `gitflow-pr-check-${label.replace(/[^\w-]/g, '_').slice(0, 80)}.html`);
  fs.writeFileSync(file, html, 'utf8');
  u.openInBrowser(file);
  return file;
}

// ---------- report ----------

// Fetches everything for one key or branch. Prints nothing.
async function gather(query, repos, opts) {
  const started = Date.now();
  const perRepo = await u.pool(repos, opts.parallel, (repo) => inspectRepo(repo, query, opts));
  const secs = ((Date.now() - started) / 1000).toFixed(1);

  const rows = [];
  perRepo.forEach((r, i) => {
    if (Array.isArray(r)) rows.push(...r);
    else rows.push({ repo: repos[i], branch: null, local: '', error: r && r.error });
  });
  // Repositories with the branch first, then the rest, both alphabetical.
  rows.sort((a, b) => (Boolean(b.branch) - Boolean(a.branch)) || a.repo.name.localeCompare(b.repo.name));

  const names = [...new Set(rows.filter((r) => r.branch).map((r) => r.branch))].sort();
  const withBranch = new Set(rows.filter((r) => r.branch).map((r) => r.repo.name)).size;
  const summary = `${withBranch} of ${repos.length} repositories have the branch · compared with ${opts.develop} · ${secs} s`;
  const title = names.length === 1 && names[0] !== query ? `${query}: ${names[0]}` : query;
  return { query, rows, names, withBranch, total: repos.length, secs, summary, title };
}

function printSection(s, opts) {
  console.log(`\n${u.color.bold(s.title)}  ${u.color.gray(s.summary)}\n`);
  if (s.names.length > 1) {
    console.log(u.color.yellow(`Heads up: the branch has different names across repositories: ${s.names.join(', ')}\n`));
  }
  // With a single branch name the BRANCH column only repeats the title, so drop it.
  const showBranch = s.names.length > 1;
  const pick = (cells) => {
    if (showBranch) return cells;
    const out = cells.filter((_, i) => i !== 1);
    if (!cells[2] && cells[1]) out[1] = cells[1]; // keep "no branch" visible
    return out;
  };
  printTable(
    pick(['REPOSITORY', 'BRANCH', 'LAST COMMIT', 'PULL REQUEST', 'REVIEWS', `IN ${opts.develop.toUpperCase()}?`, 'LOCAL']),
    s.rows.map((r) => pick(r.error ? [r.repo.name, u.color.red(`error: ${r.error}`), '', '', '', '', ''] : toCells(r, opts)))
  );
  printLinks(s.rows, opts);
  if (s.withBranch === 0) console.log(u.color.yellow(`\nNo repository has a branch for ${s.query}.`));
}

// One or more keys/branches: fetched a few at a time, printed in the order given.
async function report(queries, repos, opts) {
  const unique = [...new Set(queries)];
  const sections = await u.pool(unique, 3, (q) => gather(q, repos, opts));
  sections.forEach((s, i) => {
    if (s && s.error) console.log(u.color.red(`\n${unique[i]}: ${s.error}`));
    else printSection(s, opts);
  });
  if (opts.web) {
    const ok = sections.filter((s) => s && !s.error);
    if (ok.length) console.log(u.color.gray(`\nPage: ${writeHtml(ok, opts)}`));
  }
}

// Splits "ABC-1 ABC-2,feat/x" into ["ABC-1", "ABC-2", "feat/x"].
const split = (list) => list.flatMap((s) => String(s).split(/[\s,]+/)).map((s) => s.trim()).filter(Boolean);

function commonSpec(extra = {}) {
  const env = process.env;
  return {
    string: {
      path: env.GITFLOW_PR_PATH || process.cwd(),
      develop: env.GITFLOW_PR_DEVELOP || 'develop',
      prefixes: env.GITFLOW_PR_PREFIXES || 'feature,bugfix,fix,hotfix',
      jiraUrl: env.GITFLOW_PR_JIRA_URL || '',
      ...(extra.string || {}),
    },
    number: { parallel: 8, ...(extra.number || {}) },
    boolean: [...(extra.boolean || [])],
  };
}

// "https://acme.atlassian.net/" -> "https://acme.atlassian.net"; anything that is not http(s) is ignored.
function jiraBase(opts) {
  const v = String((opts && opts.jiraUrl) || '').trim().replace(/\/+$/, '');
  return /^https?:\/\/[^\s"'<>]+$/i.test(v) ? v : '';
}

// Link to the issue in Jira, when GITFLOW_PR_JIRA_URL is set and the text is an issue key.
function jiraHref(opts, key) {
  const base = jiraBase(opts);
  return base && /^[A-Z][A-Z0-9]+-\d+$/i.test(key) ? `${base}/browse/${encodeURIComponent(key.toUpperCase())}` : '';
}

function prefixList(prefixes) {
  return prefixes.split(/[,;\s]+/).map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean);
}

async function main(argv) {
  const { opts, positional } = u.parseArgs(argv, commonSpec({ boolean: ['web', 'noOpen'] }));
  if (opts.help) { console.log(HELP); return 0; }
  opts.prefixList = prefixList(opts.prefixes);

  await u.preflight();
  const { base, repos, source } = await u.listRepos(opts);
  if (repos.length === 0) {
    throw new Error(`No repositories to work with in ${base}. Choose them in the Repositories tab of gpr ui (or with gpr repos --set owner/name,...), or run it from the folder that holds your clones (--path / GITFLOW_PR_PATH).`);
  }
  console.log(u.color.gray(`${repos.length} ${repos.length === 1 ? 'repository' : 'repositories'} ${source === 'folder' ? 'in ' + base : 'selected on GitHub'}`));

  if (positional.length) {
    await report(split(positional), repos, opts);
    return 0;
  }
  for (;;) {
    const q = split([await u.ask('\nIssue keys (e.g. ABC-123) or branch names, separated by spaces. Empty to quit: ')]);
    if (!q.length) return 0;
    await report(q, repos, opts);
  }
}

module.exports = { main, HELP, gather, renderSections, pageHtml, shareText, split, commonSpec, prefixList, jiraBase, jiraHref, CSS };
