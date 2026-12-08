#!/usr/bin/env node
'use strict';
const { version } = require('../package.json');

const commands = { check: 'check', release: 'release', ui: 'ui', shortcut: 'shortcut', sync: 'sync', repos: 'repos', run: 'run' };
const [cmd, ...rest] = process.argv.slice(2);

if (cmd === '-v' || cmd === '--version' || cmd === 'version') {
  console.log(version);
  process.exit(0);
}

if (commands[cmd]) {
  process.argv = [process.argv[0], process.argv[1], ...rest];
  require('./cli')(commands[cmd]);
} else {
  const unknown = cmd && !['-h', '--help', 'help'].includes(cmd);
  if (unknown) console.error(`Unknown command: ${cmd}\n`);
  console.log(`gpr ${version} (gitflow-pr)

Usage:
  gpr check <ISSUE-KEY | branch>   Find an issue's branch in every repository (read-only)
  gpr release <X.Y.Z>              Create release/X.Y.Z from develop and open PRs to main
  gpr run <ISSUE-KEY | branch>     Switch your clones to the issue's branch and start the apps locally
  gpr sync                         List commits in main that are not in develop (read-only)
  gpr ui                           Open the page in the browser (branches, run locally, release, main -> develop)
  gpr shortcut                     Create a desktop icon that opens gpr ui
  gpr repos                        Choose the repositories to work with (from GitHub, no clone needed)

Run it from the folder that holds your clones, set GITFLOW_PR_PATH, or choose the repositories with gpr repos.
Help for a command: gpr check --help
Docs: https://github.com/rafaelfreire83/gitflow-pr`);
  process.exit(unknown ? 1 : 0);
}
