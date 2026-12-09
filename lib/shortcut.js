'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const u = require('./util');

const HELP = `Usage: gpr shortcut [options]

Creates a "gitflow-pr" icon that opens the "gpr ui" page with a double click.
On Windows and Linux it runs without a terminal window and stops by itself
about a minute after you close the page (or use the "stop" link on the page).
  Windows   Desktop and Start menu (search for it with the Windows key)
  macOS     Desktop (gitflow-pr.command, opens in Terminal)
  Linux     Applications menu, and the Desktop if there is one

Options:
  --path <folder>   bake this folder with your clones into the icon
                    (default: GITFLOW_PR_PATH, or the current folder if it has repositories)
  --terminal        keep a terminal window open instead (close it to stop)
  --app <names>     instead: one icon per app of "gpr run" (comma-separated), that starts the app
                    if needed and opens it in a window of its own (Windows)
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

// Hidden launcher: wscript runs node with no window at all (a .lnk to node.exe would show a console).
function windowsLauncher() {
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(base, NAME, `${NAME}.vbs`);
}

async function windows(args, remove, terminal) {
  const folders = await windowsFolders();
  if (!folders.length) throw new Error('Could not find the Desktop folder.');
  const links = folders.map((f) => path.join(f, `${NAME}.lnk`));
  const vbs = windowsLauncher();
  if (remove) {
    [...links, vbs].forEach((l) => { try { fs.unlinkSync(l); } catch { /* not there */ } });
    return links;
  }
  const quote = (a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
  let target = process.execPath;
  let targetArgs = [GPR, ...args].map(quote).join(' ');
  if (!terminal) {
    // In VBScript a double quote inside a string is written twice.
    const cmd = [process.execPath, GPR, ...args].map((a) => `"${a}"`).join(' ').replace(/"/g, '""');
    fs.mkdirSync(path.dirname(vbs), { recursive: true });
    const text = `' Opens the gitflow-pr search page without a window. Created by "gpr shortcut".\r\nCreateObject("WScript.Shell").Run "${cmd}", 0, False\r\n`;
    // UTF-16 with BOM, so wscript reads paths with accents correctly.
    fs.writeFileSync(vbs, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]));
    target = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');
    targetArgs = `"${vbs}"`;
  } else {
    try { fs.unlinkSync(vbs); } catch { /* not there */ }
  }
  const script = [
    '$ErrorActionPreference = "Stop"',
    '$shell = New-Object -ComObject WScript.Shell',
    'foreach ($lnk in $env:GPR_LINKS.Split("|")) { $s = $shell.CreateShortcut($lnk); $s.TargetPath = $env:GPR_NODE; $s.Arguments = $env:GPR_ARGS; $s.WorkingDirectory = $env:USERPROFILE; $s.IconLocation = $env:GPR_ICON; $s.Description = "Open the gitflow-pr search page"; $s.Save() }',
  ].join('; ');
  const r = await powershell(script, {
    GPR_LINKS: links.join('|'),
    GPR_NODE: target,
    GPR_ARGS: targetArgs,
    GPR_ICON: `${ICON},0`,
  });
  if (!r.ok) throw new Error(`Could not create the shortcut: ${(r.stderr || r.stdout).trim()}`);
  return links;
}

// ---------- app icons (gpr shortcut --app) ----------

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'app';

// An .ico for the app: apps[].icon is a .ico or .png file or address. A PNG is wrapped in an ICO header
// (Windows reads PNG icons inside .ico files). Without one, the gitflow-pr icon.
async function appIcon(app) {
  const src = app.icon || '';
  if (!src) return ICON;
  let buf;
  try {
    if (/^https?:\/\//i.test(src)) {
      const r = await fetch(src);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      buf = Buffer.from(await r.arrayBuffer());
    } else {
      buf = fs.readFileSync(path.resolve(u.expandHome(src)));
    }
  } catch (err) {
    console.log(u.color.yellow(`${app.name}: could not read the icon ${src} (${err.message}); using the gitflow-pr icon.`));
    return ICON;
  }
  const dir = path.join(path.dirname(windowsLauncher()), 'icons');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${slug(app.name)}.ico`);
  const isPng = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (!isPng) { fs.writeFileSync(file, buf); return file; }
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const head = Buffer.alloc(22);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
  head.writeUInt8(w >= 256 ? 0 : w, 6); head.writeUInt8(h >= 256 ? 0 : h, 7);
  head.writeUInt8(0, 8); head.writeUInt8(0, 9);
  head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12);
  head.writeUInt32LE(buf.length, 14); head.writeUInt32LE(22, 18);
  fs.writeFileSync(file, Buffer.concat([head, buf]));
  return file;
}

// One icon per app on the Desktop and in the Start menu: starts the app if needed and opens it in a window of its own.
async function windowsAppIcons(names, remove, extraArgs) {
  const run = require('./run');
  const cfg = run.runConfig({});
  const apps = names.map((n) => {
    const a = cfg.apps.find((x) => x.name.toLowerCase() === n.toLowerCase());
    if (!a) throw new Error(`No app named ${n}. Apps: ${cfg.apps.map((x) => x.name).join(', ')}`);
    return a;
  });
  const folders = await windowsFolders();
  if (!folders.length) throw new Error('Could not find the Desktop folder.');
  const wscript = path.join(process.env.SystemRoot || 'C:\Windows', 'System32', 'wscript.exe');
  const done = [];
  for (const app of apps) {
    const label = `${app.name} (local)`;
    const links = folders.map((f) => path.join(f, `${label}.lnk`));
    const vbs = path.join(path.dirname(windowsLauncher()), `app-${slug(app.name)}.vbs`);
    if (remove) {
      [...links, vbs].forEach((l) => { try { fs.unlinkSync(l); } catch { /* not there */ } });
      done.push(...links);
      continue;
    }
    const cmd = [process.execPath, GPR, 'run', '--open', app.name, ...extraArgs].map((a) => `"${a}"`).join(' ').replace(/"/g, '""');
    fs.mkdirSync(path.dirname(vbs), { recursive: true });
    const text = `' Starts ${app.name} if needed and opens it in a window of its own. Created by "gpr shortcut --app".\r\nCreateObject("WScript.Shell").Run "${cmd}", 0, False\r\n`;
    fs.writeFileSync(vbs, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]));
    const icon = await appIcon(app);
    const script = [
      '$ErrorActionPreference = "Stop"',
      '$shell = New-Object -ComObject WScript.Shell',
      'foreach ($lnk in $env:GPR_LINKS.Split("|")) { $s = $shell.CreateShortcut($lnk); $s.TargetPath = $env:GPR_NODE; $s.Arguments = $env:GPR_ARGS; $s.WorkingDirectory = $env:USERPROFILE; $s.IconLocation = $env:GPR_ICON; $s.Description = $env:GPR_DESC; $s.Save() }',
    ].join('; ');
    const r = await powershell(script, {
      GPR_LINKS: links.join('|'), GPR_NODE: wscript, GPR_ARGS: `"${vbs}"`, GPR_ICON: `${icon},0`,
      GPR_DESC: `Start ${app.name} on this computer and open it`,
    });
    if (!r.ok) throw new Error(`Could not create the icon for ${app.name}: ${(r.stderr || r.stdout).trim()}`);
    done.push(...links);
  }
  return done;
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

function linux(args, remove, terminal) {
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
    `Terminal=${terminal ? 'true' : 'false'}`,
    'Categories=Development;',
    '',
  ].join('\n');
  fs.mkdirSync(appsDir, { recursive: true });
  for (const t of targets) fs.writeFileSync(t, content, { mode: 0o755 });
  return targets;
}

async function main(argv) {
  const { opts } = u.parseArgs(argv, { string: { path: '', app: '' }, boolean: ['remove', 'terminal'] });
  if (opts.help) { console.log(HELP); return 0; }

  if (opts.app) {
    if (process.platform !== 'win32') throw new Error('App icons (--app) are only made on Windows for now. Use: gpr run --open <app>.');
    const names = String(opts.app).split(',').map((x) => x.trim()).filter(Boolean);
    const extra = opts.path ? ['--path', path.resolve(u.expandHome(opts.path))] : [];
    const files = await windowsAppIcons(names, opts.remove, extra);
    if (opts.remove) { console.log(`Removed the icons of ${names.join(', ')}.`); return 0; }
    console.log('Created:');
    for (const f of files) console.log(`  ${f}`);
    console.log(u.color.gray('Each one starts its app if it is not running (on the branch checked out now) and opens it in a window of its own.'));
    return 0;
  }

  // Which folder should the icon open? An explicit --path wins; otherwise the
  // environment variable is read when the icon runs; otherwise the current folder.
  const args = ['ui'];
  // macOS .command files always open in Terminal, so they keep the window.
  const terminal = opts.terminal || process.platform === 'darwin';
  if (!terminal) args.push('--auto-stop');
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
  if (process.platform === 'win32') files = await windows(args, opts.remove, terminal);
  else if (process.platform === 'darwin') files = mac(args, opts.remove);
  else files = linux(args, opts.remove, terminal);

  if (opts.remove) {
    console.log(`Removed the ${NAME} icon.`);
    return 0;
  }
  console.log(`Created the ${u.color.bold(NAME)} icon:`);
  for (const f of files) console.log(`  ${f}`);
  console.log(u.color.gray(terminal
    ? `It opens "gpr ui" for ${where}. Close the window to stop it.`
    : `It opens the gitflow-pr page for ${where}, without a terminal window. It stops by itself about a minute after you close the page, or with the "stop" link on the page.`));
  return 0;
}

module.exports = { main, HELP };
