'use strict';
// Shared entry: runs a command module and turns errors into a clean message + exit code.
module.exports = function cli(name) {
  const mod = require(`../lib/${name}`);
  Promise.resolve()
    .then(() => mod.main(process.argv.slice(2)))
    .then((code) => process.exit(typeof code === 'number' ? code : 0))
    .catch((err) => {
      const msg = err && err.message ? err.message : String(err);
      console.error(process.stderr.isTTY && !process.env.NO_COLOR ? `\x1b[31m${msg}\x1b[0m` : msg);
      process.exit(1);
    });
};
