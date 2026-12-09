'use strict';
// Runs one app for "gpr run" and writes its output to a log file.
// gpr starts this file detached and hidden; the app is a normal child of it, so its output
// reaches the log on every platform (a detached process on Windows loses a child's console output).
// Usage: node runner.js <log file> <command>
const fs = require('fs');
const { spawn } = require('child_process');

const [log, command] = process.argv.slice(2);
const fd = fs.openSync(log, 'w');
const child = spawn(command, { shell: true, stdio: ['ignore', fd, fd], windowsHide: true });
child.on('exit', (code) => process.exit(code == null ? 1 : code));
child.on('error', (err) => {
  fs.writeSync(fd, `\n${err.message}\n`);
  process.exit(1);
});
