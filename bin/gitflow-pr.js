#!/usr/bin/env node
'use strict';
const { version } = require('../package.json');

const commands = { check: 'check', release: 'release' };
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
  console.log(`gitflow-pr ${version}

Usage:
  gitflow-pr check <ISSUE-KEY | branch>   Find an issue's branch in every repository (read-only)
  gitflow-pr release <X.Y.Z>              Create release/X.Y.Z from develop and open PRs to main

Shortcuts:
  branch-check <ISSUE-KEY | branch>       Same as "gitflow-pr check"
  release-start <X.Y.Z>                   Same as "gitflow-pr release"

Run it from the folder that holds your clones, or set GITFLOW_PR_PATH.
Help for a command: gitflow-pr check --help
Docs: https://github.com/rafaelfreire83/gitflow-pr`);
  process.exit(unknown ? 1 : 0);
}
