'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const u = require('./util');

const HELP = `Usage: gpr shortcut [options]

Creates a "gitflow-pr" icon that opens "gpr ui" with a double click.
  Windows   Desktop and Start menu (search for it with the Windows key)
  macOS     Desktop (gitflow-pr.command)
  Linux     Applications menu, and the Desktop if there is one

Options:
  --path <folder>   bake this folder with your clones into the icon
                    (default: GITFLOW_PR_PATH, or the current folder if it has repositories)
  --remove          remove the icon
  -h, --help        show this help`;

const NAME = 'gitflow-pr';
const ICON = path.join(__dirname, '..', 'assets', 'gitflow-pr.ico');
const GPR = path.join(__dirname, '..', 'bin', 'gpr.js');

// Runs a PowerShell snippet with values passed through environment variables (no quoting issues).
function powershell(script, env) {
  // -EncodedCommand (UTF-16LE, base64) survives any quotes or symbols in the script.
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return u.exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
    env: { ...process.env, ...env },
  });
}

async function windowsFolders() {
  const r = await powershell("[Environment]::GetFolderPath('Desktop'); [Environment]::GetFolderPath('Programs')");
  const [desktop, programs] = r.stdout.split(/\r?\n/).map((s) => s.trim());
  return [desktop, programs].filter(Boolean);
}

async function windows(args, remove) {
  const folders = await windowsFolders();
  if (!folders.length) throw new Error('Could not find the Desktop folder.');
  const links = folders.map((f) => path.join(f, `${NAME}.lnk`));
  if (remove) {
    links.forEach((l) => { try { fs.unlinkSync(l); } catch { /* not there */ } });
    return links;
  }
  const script = [
    '$ErrorActionPreference = "Stop"',
    '$shell = New-Object -ComObject WScript.Shell',
    'foreach ($lnk in $env:GPR_LINKS.Split("|")) { $s = $shell.CreateShortcut($lnk); $s.TargetPath = $env:GPR_NODE; $s.Arguments = $env:GPR_ARGS; $s.WorkingDirectory = $env:USERPROFILE; $s.IconLocation = $env:GPR_ICON; $s.Description = "Open the gitflow-pr search page"; $s.Save() }',
  ].join('; ');
  const quoted = [GPR, ...args].map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)).join(' ');
  const r = await powershell(script, {
    GPR_LINKS: links.join('|'),
    GPR_NODE: process.execPath,
    GPR_ARGS: quoted,
    GPR_ICON: `${ICON},0`,
  });
  if (!r.ok) throw new Error(`Could not create the shortcut: ${(r.stderr || r.stdout).trim()}`);
  return links;
}

const sh = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

function mac(args, remove) {
  const file = path.join(os.homedir(), 'Desktop', `${NAME}.command`);
  if (remove) {
    try { fs.unlinkSync(file); } catch { /* not there */ }
    return [file];
  }
  const cmd = [process.execPath, GPR, ...args].map(sh).join(' ');
  fs.writeFileSync(file, `#!/bin/bash\n# Opens the gitflow-pr search page. Close this window to stop it.\nexec ${cmd}\n`, { mode: 0o755 });
  return [file];
}

function linux(args, remove) {
  const appsDir = path.join(os.homedir(), '.local', 'share', 'applications');
  const desktopDir = path.join(os.homedir(), 'Desktop');
  const targets = [path.join(appsDir, `${NAME}.desktop`)];
  if (fs.existsSync(desktopDir)) targets.push(path.join(desktopDir, `${NAME}.desktop`));
  if (remove) {
    targets.forEach((t) => { try { fs.unlinkSync(t); } catch { /* not there */ } });
    return targets;
  }
  const execLine = [process.execPath, GPR, ...args].map((a) => `"${a.replace(/(["`$\\])/g, '\\$1')}"`).join(' ');
  const content = [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${NAME}`,
    'Comment=Open the gitflow-pr search page',
    `Exec=${execLine}`,
    'Terminal=true',
    'Categories=Development;',
    '',
  ].join('\n');
  fs.mkdirSync(appsDir, { recursive: true });
  for (const t of targets) fs.writeFileSync(t, content, { mode: 0o755 });
  return targets;
}

async function main(argv) {
  const { opts } = u.parseArgs(argv, { string: { path: '' }, boolean: ['remove'] });
  if (opts.help) { console.log(HELP); return 0; }

  // Which folder should the icon open? An explicit --path wins; otherwise the
  // environment variable is read when the icon runs; otherwise the current folder.
  const args = ['ui'];
  let where = '';
  if (!opts.remove) {
    if (opts.path) {
      const base = path.resolve(u.expandHome(opts.path));
      args.push('--path', base);
      where = base;
    } else if (process.env.GITFLOW_PR_PATH) {
      where = `${process.env.GITFLOW_PR_PATH} (from GITFLOW_PR_PATH)`;
    } else {
      const { base, repos } = await u.findRepos(process.cwd());
      if (!repos.length) {
        throw new Error('Tell the icon where your clones are: run it from that folder, or use --path, or set GITFLOW_PR_PATH.');
      }
      args.push('--path', base);
      where = base;
    }
  }

  let files;
  if (process.platform === 'win32') files = await windows(args, opts.remove);
  else if (process.platform === 'darwin') files = mac(args, opts.remove);
  else files = linux(args, opts.remove);

  if (opts.remove) {
    console.log(`Removed the ${NAME} icon.`);
    return 0;
  }
  console.log(`Created the ${u.color.bold(NAME)} icon:`);
  for (const f of files) console.log(`  ${f}`);
  console.log(u.color.gray(`It opens "gpr ui" for ${where}. Close the window to stop it.`));
  return 0;
}

module.exports = { main, HELP };
