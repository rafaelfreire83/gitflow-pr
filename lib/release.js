'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const u = require('./util');
const i18n = require('./i18n');

const HELP = `Usage: gpr release <X.Y.Z> [options]

Does "git flow release start + publish" in every repository that changed and,
instead of "finish", opens a pull request from release/X.Y.Z to main.
No merge, no tag. Shows the plan first and only creates after you type YES.

Options:
  --path <folder>        folder with your clones   (env GITFLOW_PR_PATH, default: current folder)
  --develop <branch>     source branch             (env GITFLOW_PR_DEVELOP, default: develop)
  --main <branch>        target branch             (env GITFLOW_PR_MAIN, default: main)
  --tag-prefix <text>    tag prefix to check       (env GITFLOW_PR_TAG_PREFIX, default: v)
  --key-pattern <regex>  issue keys in commits     (env GITFLOW_PR_KEY_PATTERN, default: Jira style ABC-123)
  --jira-url <url>       link issue keys to Jira   (env GITFLOW_PR_JIRA_URL, optional)
  --parallel <n>         repositories at once      (default: 8)
  --only <list>          only these repositories, e.g. --only api,web
  --skip <list>          leave these repositories out of the release
  --allow-patch          allow X.Y.Z with Z > 0 (by default treated as a hotfix and refused)
  --yes                  skip the confirmation
  -h, --help             show this help`;

async function analyze(repo, version, opts, keyRe) {
  const full = repo.full;
  const branch = `release/${version}`;
  const r = {
    name: repo.name, full, sha: null, ahead: 0, behind: 0, keys: [],
    branchExists: false, tagExists: false, openPr: null, otherReleases: [],
    error: null, action: 'skip',
  };

  const ref = await u.ghJson(['api', `repos/${full}/git/ref/heads/${opts.develop}`, '--jq', '{sha: .object.sha}']);
  if (!ref || !ref.sha) { r.errorMsg = i18n.msg('detNoDevelop', { develop: opts.develop }); r.error = i18n.say('en', r.errorMsg); return r; }
  r.sha = ref.sha;

  const [cmp, branchExists, tagExists, prs] = await Promise.all([
    u.ghJson(['api', `repos/${full}/compare/${opts.main}...${opts.develop}`, '--jq',
      '{ahead: .ahead_by, behind: .behind_by, files: (if .files == null then -1 else (.files | length) end), messages: [.commits[].commit.message]}']),
    u.ghOk(['api', `repos/${full}/git/ref/heads/${branch}`]),
    u.ghOk(['api', `repos/${full}/git/ref/tags/${opts.tagPrefix}${version}`]),
    u.ghJson(['pr', 'list', '-R', full, '--base', opts.main, '--state', 'open', '--json', 'number,url,headRefName']),
  ]);
  if (!cmp) { r.errorMsg = i18n.msg('detCantCompare', { main: opts.main, develop: opts.develop }); r.error = i18n.say('en', r.errorMsg); return r; }

  r.ahead = Number(cmp.ahead) || 0;
  r.behind = Number(cmp.behind) || 0;
  // Files develop changed since it split from main. Commits that change nothing
  // (such as the merge that brings main back into develop) do not make a release.
  r.files = Number(cmp.files);
  r.onlyMerges = r.ahead > 0 && r.files === 0;
  const keys = new Set();
  for (const m of Array.isArray(cmp.messages) ? cmp.messages : []) {
    for (const k of String(m).match(keyRe) || []) keys.add(k);
  }
  r.keys = r.onlyMerges ? [] : [...keys].sort();
  r.branchExists = branchExists;
  r.tagExists = tagExists;

  for (const p of Array.isArray(prs) ? prs : []) {
    if (!p || !p.headRefName) continue;
    if (p.headRefName === branch) r.openPr = p.url;
    else if (/^(release|hotfix)\//.test(p.headRefName)) r.otherReleases.push(`${p.headRefName} (${p.url})`);
  }

  if (r.tagExists) r.action = 'blocked';
  else if (r.ahead === 0 || r.onlyMerges) r.action = 'no changes';
  else if (r.openPr) r.action = 'already done';
  else if (r.branchExists) r.action = 'open PR';
  else r.action = 'create branch + PR';
  return r;
}

function paintAction(a, text) {
  if (a === 'create branch + PR' || a === 'open PR') return u.color.green(text);
  if (a === 'already done') return u.color.cyan(text);
  if (a === 'left out') return u.color.yellow(text);
  if (a === 'blocked') return u.color.red(text);
  return u.color.gray(text);
}

const DEFAULT_KEY_PATTERN = '\\b(?!(?:UTF|SHA|ISO|RFC|CVE|TLS|HTTP|ES|X)-)[A-Z][A-Z0-9]+-\\d+\\b';

// Fills the release options that come from the environment (used by the CLI and by gpr ui).
function releaseOptions(opts = {}) {
  const env = process.env;
  return {
    ...opts,
    develop: opts.develop || env.GITFLOW_PR_DEVELOP || 'develop',
    main: opts.main || env.GITFLOW_PR_MAIN || 'main',
    tagPrefix: opts.tagPrefix !== undefined ? opts.tagPrefix : env.GITFLOW_PR_TAG_PREFIX !== undefined ? env.GITFLOW_PR_TAG_PREFIX : 'v',
    keyPattern: opts.keyPattern || env.GITFLOW_PR_KEY_PATTERN || DEFAULT_KEY_PATTERN,
    parallel: opts.parallel || 8,
  };
}

// Returns the normalized version or throws a readable error.
function checkVersion(raw, opts) {
  const version = String(raw || '').trim().replace(/^v/i, '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw i18n.fail('errInvalidVersion');
  if (Number(version.split('.')[2]) > 0 && !opts.allowPatch) throw i18n.fail('errHotfix', { v: version, main: opts.main });
  return version;
}

// The "details" text of a plan row, as a message that can be shown in any language.
function detailFor(r, version, opts) {
  if (r.errorMsg) return r.errorMsg;
  if (r.error) return i18n.msg('raw', { e: r.error });
  if (r.action === 'blocked') return i18n.msg('detTag', { tag: `${opts.tagPrefix}${version}` });
  if (r.action === 'no changes' && r.onlyMerges) return i18n.msg('detNoFiles', { n: r.ahead, main: opts.main });
  if (r.action === 'no changes') return i18n.msg('detNothing', { develop: opts.develop, main: opts.main });
  return i18n.msg('detCommits', { n: r.ahead, develop: opts.develop });
}

// "api, web" or ["api", "web"] -> ["api", "web"] (lower case).
function nameList(v) {
  const list = Array.isArray(v) ? v : String(v || '').split(/[\s,;]+/);
  return list.map((s) => String(s).trim().toLowerCase()).filter(Boolean);
}

// Read-only: what a release would do in every repository.
async function planRelease(version, repos, opts) {
  let keyRe;
  try { keyRe = new RegExp(opts.keyPattern, 'g'); } catch (e) { throw new Error(`Invalid key pattern: ${e.message}`); }
  const started = Date.now();
  const plan = (await u.pool(repos, opts.parallel, (repo) => analyze(repo, version, opts, keyRe)))
    .map((r, i) => (r && r.name ? r : { name: repos[i].name, full: repos[i].full, error: (r && r.error) || 'failed', errorMsg: r && r.error ? null : i18n.msg('detFailed'), action: 'skip', keys: [], otherReleases: [], behind: 0, ahead: 0 }));
  plan.sort((a, b) => a.name.localeCompare(b.name));
  // Repositories left out on purpose (--only / --skip, or unticked in gpr ui).
  const only = nameList(opts.only);
  const skip = nameList(opts.skip);
  const known = new Set(plan.map((r) => r.name.toLowerCase()));
  for (const n of [...only, ...skip]) {
    if (!known.has(n)) throw i18n.fail('errUnknownRepo', { name: n, list: plan.map((r) => r.name).join(', ') });
  }
  for (const r of plan) {
    r.candidate = r.action === 'create branch + PR' || r.action === 'open PR';
    const name = r.name.toLowerCase();
    if (r.candidate && ((only.length && !only.includes(name)) || skip.includes(name))) r.action = 'left out';
  }

  for (const r of plan) {
    r.detailMsg = r.action === 'left out' ? i18n.msg('detLeftOut', { n: r.ahead, develop: opts.develop }) : detailFor(r, version, opts);
    r.detail = i18n.say('en', r.detailMsg);
  }

  const warningMsgs = [];
  for (const r of plan) {
    if (r.behind > 0 && r.action !== 'skip' && r.action !== 'left out') {
      warningMsgs.push(i18n.msg('warnBehind', { repo: r.name, main: opts.main, develop: opts.develop, n: r.behind }));
    }
    for (const o of r.otherReleases || []) warningMsgs.push(i18n.msg('warnOtherPr', { repo: r.name, main: opts.main, pr: o }));
  }
  const warnings = warningMsgs.map((m) => i18n.say('en', m));
  const todo = plan.filter((r) => r.action === 'create branch + PR' || r.action === 'open PR');
  const keys = [...new Set(todo.flatMap((r) => r.keys))].sort();
  return {
    version,
    branch: `release/${version}`,
    develop: opts.develop,
    main: opts.main,
    tagPrefix: opts.tagPrefix,
    plan,
    warnings,
    warningMsgs,
    todo,
    keys,
    seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
  };
}

// Creates the release branch (when missing) and the pull request in each repository of the plan.
async function createRelease(planned, opts, onProgress = () => {}) {
  const { version, branch } = planned;
  const results = [];
  for (const r of planned.todo) {
    if (r.action === 'create branch + PR') {
      const ok = await u.ghOk(['api', '-X', 'POST', `repos/${r.full}/git/refs`, '-f', `ref=refs/heads/${branch}`, '-f', `sha=${r.sha}`]);
      if (!ok) {
        const errorMsg = i18n.msg('resBranchError');
        const res = { name: r.name, ok: false, error: i18n.say('en', errorMsg), errorMsg };
        results.push(res); onProgress(res);
        continue;
      }
    }
    const body = [
      `Release ${version}`,
      '',
      `From \`${opts.develop}\` to \`${opts.main}\` (${r.ahead} commit(s)).`,
      `Issue keys referenced in commits: ${r.keys.length ? r.keys.join(', ') : 'none'}`,
      '',
      `Created with [gitflow-pr](https://github.com/rafaelfreire83/gitflow-pr). Merge after review; tag \`${opts.tagPrefix}${version}\` after deploy.`,
      '',
    ].join('\n');
    const bodyFile = path.join(os.tmpdir(), `gitflow-pr-body-${process.pid}-${r.name}.md`);
    fs.writeFileSync(bodyFile, body, 'utf8');
    const out = await u.exec('gh', ['pr', 'create', '-R', r.full, '--base', opts.main, '--head', branch,
      '--title', `Release ${version}`, '--body-file', bodyFile]);
    try { fs.unlinkSync(bodyFile); } catch { /* ignore */ }
    let res;
    if (out.ok) {
      res = { name: r.name, ok: true, url: (/(https:\/\/\S+)/.exec(out.stdout) || [])[1] || '' };
    } else {
      const errorMsg = i18n.msg('resPrFailed', { e: (out.stderr || out.stdout).trim() });
      res = { name: r.name, ok: false, error: i18n.say('en', errorMsg), errorMsg };
    }
    results.push(res); onProgress(res);
  }
  return results;
}

async function main(argv) {
  const env = process.env;
  const parsed = u.parseArgs(argv, {
    string: {
      path: env.GITFLOW_PR_PATH || process.cwd(),
      develop: '',
      main: '',
      tagPrefix: env.GITFLOW_PR_TAG_PREFIX !== undefined ? env.GITFLOW_PR_TAG_PREFIX : 'v',
      keyPattern: '',
      only: '',
      skip: '',
      jiraUrl: env.GITFLOW_PR_JIRA_URL || '',
    },
    number: { parallel: 8 },
    boolean: ['allowPatch', 'yes'],
  });
  const opts = releaseOptions(parsed.opts);
  const positional = parsed.positional;
  if (opts.help) { console.log(HELP); return 0; }
  if (positional.length > 1) throw new Error(`Expected one version, got: ${positional.join(' ')}`);
  try { new RegExp(opts.keyPattern, 'g'); } catch (e) { throw new Error(`Invalid --key-pattern: ${e.message}`); }

  await u.preflight();
  let version;
  try {
    version = checkVersion(positional[0] || (await u.ask('Release version (e.g. 1.4.0): ')), opts);
  } catch (e) {
    throw new Error(e.message.replace('allow patch versions.', 'run again with --allow-patch.'));
  }

  const { base, repos } = await u.listRepos(opts);
  if (repos.length === 0) {
    throw new Error(`No repositories to work with in ${base}. Choose them in the Repositories tab of gpr ui (or with gpr repos --set owner/name,...), or run it from the folder that holds your clones (--path / GITFLOW_PR_PATH).`);
  }

  console.log(`\nAnalyzing ${repos.length} repositories for release/${version} (${opts.develop} -> ${opts.main})...\n`);
  const planned = await planRelease(version, repos, opts);

  console.log(u.color.gray(`  ${'REPOSITORY'.padEnd(24)} ${'ACTION'.padEnd(20)} DETAILS`));
  for (const r of planned.plan) {
    let det = r.detail;
    if (!r.error && r.action !== 'blocked' && r.action !== 'no changes' && r.action !== 'left out') {
      if (r.keys.length) det += ` · ${r.keys.join(', ')}`;
      if (r.openPr) det += ` · ${r.openPr}`;
    }
    console.log(paintAction(r.action, `  ${r.name.padEnd(24)} ${r.action.padEnd(20)} ${det}`));
  }
  console.log(u.color.gray(`\n  Analysis took ${planned.seconds} s`));

  if (planned.warnings.length) {
    console.log(u.color.yellow('\n  WARNING'));
    for (const w of planned.warnings) console.log(u.color.yellow(`  - ${w}`));
  }

  if (planned.todo.length === 0) { console.log('\nNothing to create.'); return 0; }
  console.log(`\nWill create ${planned.branch} and a pull request to ${opts.main} in ${planned.todo.length} repositories.`);
  if (planned.keys.length) {
    const check = require('./check');
    const keys = planned.keys.map((k) => { const h = check.jiraHref(opts, k); return h ? u.link(k, h) : k; });
    console.log(`Issue keys referenced in commits: ${keys.join(', ')}`);
  }

  if (!opts.yes) {
    const ok = (await u.ask('\nType YES to create: ')).trim().toUpperCase();
    if (ok !== 'YES') { console.log('Cancelled. Nothing was created.'); return 0; }
  }

  const results = await createRelease(planned, opts, (res) => {
    const label = `  ${res.name.padEnd(24)} `;
    console.log(label + (res.ok ? u.color.green(`ok  ${res.url}`) : u.color.red(res.error)));
  });
  const created = results.filter((r) => r.ok).length;
  console.log(`\n${created} pull request(s) opened. Next: review and merge them into ${opts.main}, deploy, then tag ${opts.tagPrefix}${version}.`);
  return created === planned.todo.length ? 0 : 1;
}

module.exports = { main, HELP, releaseOptions, checkVersion, planRelease, createRelease };
