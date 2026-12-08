'use strict';
const u = require('./util');

const HELP = `Usage: gpr repos [options]

Shows which repositories gitflow-pr works with, and changes them.
By default it uses the clones in your folder (--path / GITFLOW_PR_PATH).
Once you save a list, every command uses it instead, straight from GitHub:
no clone or folder needed. The Repositories tab of "gpr ui" does the same with checkboxes.

  gpr repos                          show the repositories in use
  gpr repos --available              list every repository your GitHub login can see
  gpr repos --set owner/a,owner/b    work with these repositories
  gpr repos --clear                  forget the list and use the folder again

Options:
  --path <folder>       folder with your clones   (env GITFLOW_PR_PATH, default: current folder)
  -h, --help            show this help

The environment variable GITFLOW_PR_REPOS (owner/a,owner/b) overrides the saved list.`;

async function main(argv) {
  const { opts } = u.parseArgs(argv, {
    string: { path: process.env.GITFLOW_PR_PATH || process.cwd(), set: '' },
    number: {},
    boolean: ['available', 'clear'],
  });
  if (opts.help) { console.log(HELP); return 0; }

  if (opts.available) {
    await u.preflight();
    const all = await u.githubRepos();
    for (const r of all) {
      const tags = [r.private ? 'private' : '', r.archived ? 'archived' : ''].filter(Boolean).join(', ');
      console.log(`  ${r.full.padEnd(48)} ${u.color.gray(String(r.pushed || '').slice(0, 10))} ${u.color.gray(tags)}`);
    }
    console.log(u.color.gray(`\n  ${all.length} repositories`));
    return 0;
  }

  if (opts.clear || opts.set) {
    const list = opts.clear ? [] : u.repoList(opts.set);
    if (opts.set && !list.length) throw new Error('Use owner/name, e.g. --set acme/api,acme/web');
    const saved = u.saveRepoList(list);
    console.log(saved.repos.length
      ? `Saved ${saved.repos.length} repositories in ${saved.file}`
      : `List cleared. gitflow-pr uses the clones in the folder again.`);
  }

  const cur = await u.listRepos(opts).catch((err) => ({ repos: [], source: 'folder', base: opts.path, error: err.message }));
  const from = cur.source === 'env' ? 'GITFLOW_PR_REPOS'
    : cur.source === 'saved' ? `saved list (${u.configFile()})`
    : `clones in ${cur.base}`;
  console.log(`\nRepositories in use, from the ${from}:\n`);
  for (const r of cur.repos) console.log(`  ${r.full.padEnd(48)} ${u.color.gray(r.dir ? 'clone: ' + r.dir : '')}`);
  if (!cur.repos.length) console.log(u.color.yellow(`  none${cur.error ? ` (${cur.error})` : ''}. Choose them with gpr repos --set owner/a,owner/b or in gpr ui.`));
  return 0;
}

module.exports = { main, HELP };
