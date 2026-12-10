'use strict';

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { URL } = require('url');
const u = require('./util');
const check = require('./check');
const release = require('./release');
const sync = require('./sync');
const run = require('./run');
const { spawn } = require('child_process');
const i18n = require('./i18n');

const HELP = `Usage: gpr ui [options]

Opens a search page in your browser, served only on this computer (127.0.0.1).
Type one or more issue keys or branch names and press Enter to see the same
report as "gpr check". The Run locally tab does what "gpr run" does.
The Release tab shows the release plan and creates
the release branches and pull requests after you confirm. Stop it with Ctrl+C.

Options:
  --port <n>            port to use               (default: 4517, or the next free one)
  --path <folder>       folder with your clones   (env GITFLOW_PR_PATH, default: current folder)
  --develop <branch>    integration branch        (env GITFLOW_PR_DEVELOP, default: develop)
  --prefixes <list>     branch prefixes           (env GITFLOW_PR_PREFIXES, default: feature,bugfix,fix,hotfix)
  --jira-url <url>      link issue keys to Jira   (env GITFLOW_PR_JIRA_URL, optional)
  --parallel <n>        repositories at once      (default: 8)
  --no-open             do not open the browser
  --auto-stop           stop by itself about a minute after the page is closed
                        (used by the icon from "gpr shortcut", which runs without a window)
  -h, --help            show this help`;

function page(info, develop, main, jiraUrl, lang) {
  const { base, repos: { length: repoCount }, source } = info;
  const e = u.escapeHtml;
  const T = (key, vars) => e(i18n.t(lang, key, vars));
  // The browser script gets the texts it needs as JSON ("<" escaped so nothing can close the script tag).
  const texts = JSON.stringify(i18n.MSG[lang] || i18n.MSG.en).replace(/</g, '\\u003c');
  const strong = (x) => `<strong>${e(x)}</strong>`;
  return `<!DOCTYPE html>
<html lang="${lang === 'pt' ? 'pt-BR' : 'en'}" data-theme="dark">
<head>
<script>try { if (localStorage.getItem('gpr-theme') === 'light') document.documentElement.setAttribute('data-theme', 'light'); } catch (e) { /* ignore */ }</script>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>gitflow-pr</title>
${u.FAVICON_TAG}
<style>${check.CSS}
.bar { display: flex; gap: 8px; margin: 8px 0 6px; position: relative; }
.field { flex: 1; position: relative; }
.field input { width: 100%; box-sizing: border-box; }
.suggest { position: absolute; left: 0; right: 0; top: 100%; margin: 4px 0 0; padding: 4px 0; list-style: none; background: #fff; border: 1px solid #dfe1e6; border-radius: 6px; box-shadow: 0 4px 12px rgba(9,30,66,.15); z-index: 10; max-height: 360px; overflow-y: auto; }
.suggest[hidden] { display: none; }
.suggest li { display: flex; justify-content: space-between; gap: 12px; padding: 7px 12px; cursor: pointer; font-size: 14px; }
.suggest li.active, .suggest li:hover { background: #deebff; }
.suggest .name { font-family: Consolas, Menlo, monospace; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.suggest .key { font-weight: 600; }
.suggest .detail { color: #6b778c; font-size: 12px; white-space: nowrap; }
.suggest mark { background: #fff0b3; color: inherit; padding: 0; }
.loaded { color: #97a0af; font-size: 12px; }
.loaded a { cursor: pointer; }
.bar input { font: inherit; font-size: 16px; padding: 10px 12px; border: 1px solid #c1c7d0; border-radius: 6px; background: #fff; color: #172b4d; }
.bar input:focus { outline: 2px solid #4c9aff; border-color: #4c9aff; }
.bar button { font: inherit; font-size: 15px; padding: 10px 18px; border: 0; border-radius: 6px; background: #0052cc; color: #fff; cursor: pointer; }
.bar button:disabled { background: #97a0af; cursor: default; }
.hint { color: #6b778c; font-size: 13px; margin-bottom: 18px; }
.run-apps-title { font-size: 16px; margin: 28px 0 8px; }
.run-vars { display: grid; grid-template-columns: max-content minmax(220px, 520px); gap: 8px 12px; align-items: center; margin: 8px 0; }
.run-vars input { width: 100%; box-sizing: border-box; }
.run-presets { margin: 6px 0; }
tr.run-hit td { background: rgba(46, 160, 67, 0.10); }
tr.run-hit td:first-child { box-shadow: inset 3px 0 0 #2ea043; }
.run-server { margin: 20px 0 8px; }
.run-server > summary { cursor: pointer; display: inline-block; padding: 6px 12px; border: 1px solid #dfe1e6; border-radius: 6px; font-size: 13px; }
html[data-theme="dark"] .run-server > summary { border-color: #30363d; }
.run-server[open] > summary { margin-bottom: 8px; }
.run-presets button { margin-right: 6px; }
.run-link { margin-left: 4px; }
.run-log { max-height: 360px; overflow: auto; font-size: 12px; padding: 10px; border: 1px solid #dfe1e6; border-radius: 6px; white-space: pre-wrap; }
html[data-theme="dark"] .run-log { border-color: #30363d; background: #0d1117; }
.recent { display: flex; flex-wrap: wrap; gap: 6px; margin: -8px 0 18px; }
.recent .chip { display: inline-flex; align-items: center; border: 1px solid #dfe1e6; border-radius: 12px; background: #fff; overflow: hidden; }
.recent .chip button { font: inherit; font-size: 12px; border: 0; background: none; color: #42526e; cursor: pointer; }
.recent .chip .run { padding: 2px 4px 2px 10px; }
.recent .chip .del { padding: 2px 8px 2px 4px; color: #97a0af; font-size: 14px; line-height: 1; }
.recent .chip .del:hover { color: #bf2600; }
.recent .chip:hover { border-color: #c1c7d0; }
.recent .clear { font: inherit; font-size: 12px; border: 0; background: none; color: #6b778c; cursor: pointer; text-decoration: underline; padding: 2px 4px; }
.status { color: #6b778c; font-size: 14px; margin: 12px 0; }
.error { color: #bf2600; }
#results h1 { margin-top: 28px; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid #dfe1e6; margin: 14px 0 12px; }
.tabs button { font: inherit; font-size: 14px; border: 0; background: none; padding: 8px 14px; color: #5e6c84; cursor: pointer; border-bottom: 2px solid transparent; margin-bottom: -1px; }
.tabs button.on { color: #0052cc; border-bottom-color: #0052cc; font-weight: 600; }
.tabs button:hover { color: #172b4d; }
.check-label { color: #6b778c; font-size: 13px; }
#rplan h1 { margin-top: 18px; }
#rplan .notice ul { margin: 6px 0 0 18px; padding: 0; }
.keys { margin: 12px 0; font-size: 14px; }
.keys a, .keys span.mono { margin-right: 6px; }
.confirm { background: #fff; border: 1px solid #dfe1e6; border-radius: 6px; padding: 14px; margin-top: 16px; }
.confirm p { margin: 0 0 10px; font-size: 14px; }
.confirm .row { display: flex; gap: 8px; }
.confirm input { font: inherit; font-size: 15px; padding: 8px 10px; border: 1px solid #c1c7d0; border-radius: 6px; width: 180px; }
.restart { font: inherit; font-size: 15px; padding: 10px 18px; border: 0; border-radius: 6px; background: #0052cc; color: #fff; cursor: pointer; }
.restart:disabled { opacity: .6; cursor: default; }
.confirm button { font: inherit; font-size: 15px; padding: 8px 16px; border: 0; border-radius: 6px; background: #de350b; color: #fff; cursor: pointer; }
.confirm button:disabled { background: #c1c7d0; cursor: default; }
.results-list { list-style: none; padding: 0; margin: 12px 0 0; font-size: 14px; }
.results-list li { padding: 4px 0; }
.theme { cursor: pointer; }
.top-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.top-actions { display: flex; gap: 8px; }
.icon-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 6px; width: 30px; height: 30px; box-sizing: border-box; font-size: 13px; line-height: 1.2; border-radius: 6px; cursor: pointer; background: transparent; color: inherit; border: 1px solid #dfe1e6; }
.icon-btn:hover { background: rgba(127, 127, 127, 0.12); }
html[data-theme="dark"] .icon-btn { border-color: #30363d; }
#stop:hover { color: #f85149; border-color: #f85149; }
.icon-btn.text { width: auto; padding: 5px 10px; }
.icon-btn.danger:hover { color: #f85149; border-color: #f85149; }
.share-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: -4px 0 12px; }
.share-actions[hidden] { display: none; }
.share-msg { font-size: 13px; color: #6b778c; }
.share-msg.error { color: #de350b; }
.skel-row td { padding: 14px 12px; }
.skel { display: block; height: 12px; border-radius: 6px; background: linear-gradient(90deg, rgba(127,127,127,.12) 25%, rgba(127,127,127,.28) 37%, rgba(127,127,127,.12) 63%); background-size: 400% 100%; animation: skel 1.2s ease infinite; }
.skel + .skel { margin-top: 8px; height: 10px; width: 60%; }
@keyframes skel { 0% { background-position: 100% 50%; } 100% { background-position: 0 50%; } }
.run-actions { display: flex; gap: 8px; margin: 8px 0 4px; flex-wrap: wrap; }
header.top { position: sticky; top: 0; z-index: 20; margin: -24px -24px 12px; padding: 24px 24px 0; background: #fafbfc; }
header.top .tabs { margin-bottom: 0; }
header.top.shadow { box-shadow: 0 2px 6px rgba(9,30,66,.12); }
html[data-theme="dark"] header.top { background: #0d1117; }
html[data-theme="dark"] header.top.shadow { box-shadow: 0 2px 8px rgba(1,4,9,.8); }
.owner { margin: 14px 0 6px; font-size: 13px; font-weight: 600; color: #5e6c84; text-transform: uppercase; letter-spacing: .03em; }
.repo-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 4px 16px; }
.repo-grid label { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: 6px; font-size: 14px; cursor: pointer; }
.repo-grid label:hover { background: #f4f5f7; }
.repo-grid label.on { font-weight: 600; }
.repo-grid .when { margin-left: auto; color: #97a0af; font-size: 12px; font-weight: normal; }
html[data-theme="dark"] .owner { color: #8b949e; }
html[data-theme="dark"] .repo-grid label:hover { background: #1c2128; }
html[data-theme="dark"] .repo-grid .when { color: #6e7681; }
html[data-theme="dark"] .bar input, html[data-theme="dark"] .confirm input { background: #0d1117; color: #e6edf3; border-color: #30363d; }
html[data-theme="dark"] .bar input:focus { outline-color: #1f6feb; border-color: #1f6feb; }
html[data-theme="dark"] .bar button { background: #1f6feb; }
html[data-theme="dark"] .bar button:disabled, html[data-theme="dark"] .confirm button:disabled { background: #30363d; color: #6e7681; }
html[data-theme="dark"] .confirm button { background: #da3633; }
html[data-theme="dark"] .hint, html[data-theme="dark"] .status, html[data-theme="dark"] .check-label { color: #8b949e; }
html[data-theme="dark"] .loaded { color: #6e7681; }
html[data-theme="dark"] .error { color: #ff7b72; }
html[data-theme="dark"] .suggest { background: #161b22; border-color: #30363d; box-shadow: 0 8px 24px rgba(1,4,9,.6); }
html[data-theme="dark"] .suggest li.active, html[data-theme="dark"] .suggest li:hover { background: #1f2d3d; }
html[data-theme="dark"] .suggest .detail { color: #8b949e; }
html[data-theme="dark"] .suggest mark { background: rgba(187,128,9,.4); }
html[data-theme="dark"] .recent .chip { background: #161b22; border-color: #30363d; }
html[data-theme="dark"] .recent .chip button { color: #c9d1d9; }
html[data-theme="dark"] .recent .chip .del { color: #6e7681; }
html[data-theme="dark"] .recent .chip .del:hover { color: #ff7b72; }
html[data-theme="dark"] .recent .clear { color: #8b949e; }
html[data-theme="dark"] .tabs { border-bottom-color: #30363d; }
html[data-theme="dark"] .tabs button { color: #8b949e; }
html[data-theme="dark"] .tabs button:hover { color: #e6edf3; }
html[data-theme="dark"] .tabs button.on { color: #e6edf3; border-bottom-color: #f78166; }
html[data-theme="dark"] .confirm { background: #161b22; border-color: #30363d; }
</style>
</head>
<body data-repos="${repoCount}" data-jira="${e(jiraUrl)}" data-main="${e(main)}" data-develop="${e(develop)}">
<header class="top">
<div class="top-row"><h1 style="margin-top:0">gitflow-pr</h1><div class="top-actions"><button type="button" id="theme" class="icon-btn theme"></button><button type="button" id="stop" class="icon-btn" title="${T('stopTitle')}" aria-label="${T('stop')}"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 1.5v6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><path d="M4.6 3.6a5.5 5.5 0 1 0 6.8 0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg></button></div></div>
<div class="meta">${!repoCount ? `<span class="alert">${T('noReposYet')}</span>`
    : source === 'folder' ? `${T('reposIn', { n: repoCount })} <span class="mono">${e(base)}</span>`
    : T('reposGithub', { n: repoCount })} · <strong>${e(develop)}</strong> → <strong>${e(main)}</strong></div>
<nav class="tabs"><button type="button" data-tab="check" class="on">${T('tabBranches')}</button><button type="button" data-tab="run">${T('tabRun')}</button><button type="button" data-tab="release">${T('tabRelease')}</button><button type="button" data-tab="sync">${T('tabSync')}</button><button type="button" data-tab="repos">${T('tabRepos')}</button></nav>
</header>
<section id="tab-check">
<form class="bar" id="f">
  <div class="field">
    <input id="q" autocomplete="off" spellcheck="false" autofocus placeholder="ABC-123  feat/push-notification  ABC-124" role="combobox" aria-autocomplete="list" aria-controls="suggest" aria-expanded="false">
    <ul class="suggest" id="suggest" role="listbox" hidden></ul>
  </div>
  <button id="go" type="submit">${T('search')}</button>
</form>
<div class="hint">${T('hintCheck')} <span class="loaded" id="loaded">${T('loadingBranches')}</span></div>
<div class="recent" id="recent"></div>
<div class="status" id="status"></div>
<div class="share-actions" id="share" hidden><button type="button" id="scopy" class="icon-btn text" title="${T('shareCopyTitle')}"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="1.5" fill="none"/><path d="M10.5 3.5v-.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h.5" stroke="currentColor" stroke-width="1.5" fill="none"/></svg><span>${T('shareCopy')}</span></button><button type="button" id="sdown" class="icon-btn text" title="${T('shareDownloadTitle')}"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 2v8M4.5 6.8 8 10.3l3.5-3.5M3 13.5h10" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg><span>${T('shareDownload')}</span></button><span class="share-msg" id="smsg"></span></div>
<div id="results"></div>
</section>
<section id="tab-run" hidden>
<form class="bar" id="uf">
  <div class="field">
    <input id="uq" autocomplete="off" spellcheck="false" placeholder="ABC-123" role="combobox" aria-autocomplete="list" aria-controls="usuggest" aria-expanded="false">
    <ul class="suggest" id="usuggest" role="listbox" hidden></ul>
  </div>
  <button id="ugo" type="submit">${T('runGo')}</button>
</form>
<div class="hint">${T('runHint')}</div>
<div class="run-actions"><button type="button" id="ureset" class="icon-btn text"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M5.5 3.5 2.5 6.5l3 3" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 6.5h6.5a4 4 0 0 1 0 8H6" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg><span>${T('runReset')}</span></button><button type="button" id="ustopall" class="icon-btn text danger"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor"/></svg><span>${T('runStopAll')}</span></button></div>
<div class="status" id="ustatus"></div>
<div id="uresults"></div>
<h2 class="run-apps-title">${T('runApps')}</h2>
<div class="hint">${T('runPickHint')}</div>
<div id="uapps"></div>
<details id="uvarsbox" class="run-server" hidden>
<summary id="uvarssum">${T('runVars')}</summary>
<div class="hint">${T('runVarsHint')}</div>
<div id="uvars"></div>
</details>
<div id="ulog"></div>
</section>
<section id="tab-release" hidden>
<form class="bar" id="rf">
  <div class="field"><input id="rv" autocomplete="off" spellcheck="false" placeholder="${T('versionPlaceholder')}"></div>
  <button id="rgo" type="submit">${T('showPlan')}</button>
</form>
<div class="hint">${e(i18n.t(lang, 'hintRelease', { branch: '\u0001', develop: '\u0002', main: '\u0003' }))
    .replace('\u0001', '<span class="mono">release/X.Y.Z</span>').replace('\u0002', strong(develop)).replace('\u0003', strong(main))} <label class="check-label"><input type="checkbox" id="rpatch"> ${T('allowPatch')}</label></div>
<div class="status" id="rstatus"></div>
<div id="rplan"></div>
</section>
<section id="tab-sync" hidden>
<div class="bar"><button id="sgo" type="button">${T('syncCheck')}</button></div>
<div class="hint">${T('syncHint', { main, develop })}</div>
<div class="status" id="sstatus"></div>
<div id="sresults"></div>
</section>
<section id="tab-repos" hidden>
<div class="bar">
  <div class="field"><input id="pf" autocomplete="off" spellcheck="false" placeholder="${T('reposFilter')}"></div>
  <button id="psave" type="button">${T('reposSave')}</button>
</div>
<div class="hint">${T('reposHint')} <a id="pall" style="cursor:pointer">${T('reposSelectShown')}</a> · <a id="pnone" style="cursor:pointer">${T('reposClearShown')}</a> · <a id="pfolder" style="cursor:pointer" title="${T('reposUseFolderTitle')}">${T('reposUseFolder')}</a></div>
<div class="status" id="pstatus"></div>
<div id="plist"></div>
</section>
<script>
var TEXTS = ${texts};
(function () {
  var top = document.querySelector('header.top');
  function shade() { top.className = window.scrollY > 4 ? 'top shadow' : 'top'; }
  window.addEventListener('scroll', shade, { passive: true });
})();
(function () {
  var link = document.getElementById('theme');
  function label() {
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    var sun = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="currentColor"/><g stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M8 1v1.6M8 13.4V15M1 8h1.6M13.4 8H15M3 3l1.1 1.1M11.9 11.9 13 13M3 13l1.1-1.1M11.9 4.1 13 3"/></g></svg>';
    var moon = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M13.5 10.2A5.8 5.8 0 0 1 5.8 2.5a5.8 5.8 0 1 0 7.7 7.7z" fill="currentColor"/></svg>';
    link.innerHTML = dark ? sun : moon;
    link.title = dark ? t('themeLight') : t('themeDark');
    link.setAttribute('aria-label', link.title);
  }
  link.onclick = function () {
    var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('gpr-theme', next); } catch (e) { /* ignore */ }
    label();
  };
  setTimeout(label, 0);
})();
// Placeholder table shown while a search is running.
function skeletonTable(heads, widths, n) {
  var table = document.createElement('table');
  var thead = document.createElement('thead'); var hr = document.createElement('tr');
  heads.forEach(function (h) { var th = document.createElement('th'); th.textContent = h; hr.appendChild(th); });
  thead.appendChild(hr); table.appendChild(thead);
  var tbody = document.createElement('tbody');
  for (var i = 0; i < n; i++) {
    var tr = document.createElement('tr'); tr.className = 'skel-row';
    widths.forEach(function (w) {
      var td = document.createElement('td');
      var a = document.createElement('span'); a.className = 'skel'; a.style.width = w + '%';
      var b = document.createElement('span'); b.className = 'skel';
      td.appendChild(a); td.appendChild(b); tr.appendChild(td);
    });
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  return table;
}
function t(key, vars) {
  var s = TEXTS[key] != null ? TEXTS[key] : key;
  if (vars) s = s.replace(/\\{(\\w+)\\}/g, function (m, k) { return vars[k] != null ? String(vars[k]) : m; });
  return s;
}
</script>
<script>
(function () {
  var form = document.getElementById('f');
  var input = document.getElementById('q');
  var button = document.getElementById('go');
  var status = document.getElementById('status');
  var results = document.getElementById('results');
  var recentBox = document.getElementById('recent');
  var KEY = 'gpr-recent';
  var list = document.getElementById('suggest');
  var loaded = document.getElementById('loaded');
  var data = { branches: [], keys: [] };
  var items = [];
  var active = -1;

  function loadBranches(refresh) {
    loaded.textContent = t('loadingBranches');
    fetch('/api/branches' + (refresh ? '?refresh=1' : ''))
      .then(function (r) { if (!r.ok) throw new Error('failed'); return r.json(); })
      .then(function (d) {
        data = d;
        loaded.innerHTML = '';
        loaded.appendChild(document.createTextNode(t('branchesLoaded', { b: d.branches.length, r: d.repos })));
        var a = document.createElement('a');
        a.textContent = t('refresh');
        a.onclick = function () { loadBranches(true); };
        loaded.appendChild(a);
      })
      .catch(function () { loaded.textContent = t('branchesFailed'); });
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function highlight(text, token) {
    var i = text.toLowerCase().indexOf(token.toLowerCase());
    if (i < 0 || !token) return esc(text);
    return esc(text.slice(0, i)) + '<mark>' + esc(text.slice(i, i + token.length)) + '</mark>' + esc(text.slice(i + token.length));
  }
  // The suggestion list, for any search box: the Branches tab and the Run locally tab.
  function makeSuggest(input, list) {
  var items = [];
  var active = -1;
  function currentToken() {
    var v = input.value;
    var end = input.selectionStart == null ? v.length : input.selectionStart;
    var start = v.slice(0, end).search(/[^\\s,]*$/);
    return { start: start, end: end, text: v.slice(start, end) };
  }
  function closeList() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    items = [];
    active = -1;
  }
  function render(token) {
    list.innerHTML = '';
    items.forEach(function (it, i) {
      var li = document.createElement('li');
      li.setAttribute('role', 'option');
      if (i === active) li.className = 'active';
      li.innerHTML = '<span class="name' + (it.isKey ? ' key' : '') + '">' + highlight(it.value, token) + '</span><span class="detail">' + esc(it.detail) + '</span>';
      li.onmousedown = function (ev) { ev.preventDefault(); choose(i); };
      list.appendChild(li);
    });
    list.hidden = items.length === 0;
    input.setAttribute('aria-expanded', items.length ? 'true' : 'false');
  }
  function suggest() {
    var tok = currentToken();
    var q = tok.text.toLowerCase();
    if (q.length < 1) { closeList(); return; }
    var out = [];
    data.keys.forEach(function (k) {
      var i = k.key.toLowerCase().indexOf(q);
      if (i >= 0) out.push({ value: k.key, isKey: true, rank: i === 0 ? 0 : 2, detail: k.branches.length === 1 ? k.branches[0] : t('nBranches', { n: k.branches.length }) });
    });
    data.branches.forEach(function (b) {
      var i = b.name.toLowerCase().indexOf(q);
      if (i >= 0) out.push({ value: b.name, isKey: false, rank: i === 0 ? 1 : 3, detail: b.repos.length === 1 ? b.repos[0] : t('nRepos', { n: b.repos.length }) });
    });
    out.sort(function (a, b) { return a.rank - b.rank || a.value.localeCompare(b.value); });
    items = out.slice(0, 12);
    active = items.length ? 0 : -1;
    render(tok.text);
  }
  function choose(i) {
    var it = items[i];
    if (!it) return;
    var tok = currentToken();
    var v = input.value;
    var after = v.slice(tok.end).replace(/^[^\\s,]*/, '');
    input.value = v.slice(0, tok.start) + it.value + ' ' + after.replace(/^\\s+/, '');
    var pos = tok.start + it.value.length + 1;
    input.setSelectionRange(pos, pos);
    closeList();
    input.focus();
  }

  input.addEventListener('input', suggest);
  input.addEventListener('click', suggest);
  input.addEventListener('blur', function () { setTimeout(closeList, 100); });
  input.addEventListener('keydown', function (ev) {
    if (list.hidden) return;
    if (ev.key === 'ArrowDown') { ev.preventDefault(); active = (active + 1) % items.length; render(currentToken().text); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); active = (active - 1 + items.length) % items.length; render(currentToken().text); }
    else if (ev.key === 'Enter' || ev.key === 'Tab') { if (active >= 0) { ev.preventDefault(); choose(active); } }
    else if (ev.key === 'Escape') { ev.preventDefault(); closeList(); }
  });
  return { close: closeList };
  }
  var mainSuggest = makeSuggest(input, list);
  function closeList() { mainSuggest.close(); }
  var runBox = document.getElementById('uq');
  if (runBox) makeSuggest(runBox, document.getElementById('usuggest'));

  function loadRecent() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; }
  }
  function storeRecent(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 8))); } catch (e) { /* ignore */ }
    drawRecent();
  }
  function saveRecent(q) {
    var list = loadRecent().filter(function (x) { return x !== q; });
    list.unshift(q);
    storeRecent(list);
  }
  function removeRecent(q) {
    storeRecent(loadRecent().filter(function (x) { return x !== q; }));
  }
  function drawRecent() {
    recentBox.innerHTML = '';
    var list = loadRecent();
    list.forEach(function (q) {
      var chip = document.createElement('span');
      chip.className = 'chip';
      var run1 = document.createElement('button');
      run1.type = 'button';
      run1.className = 'run';
      run1.textContent = q;
      run1.title = t('searchAgain');
      run1.onclick = function () { input.value = q; run(q); };
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.textContent = '\u00d7';
      del.title = t('remove');
      del.setAttribute('aria-label', t('remove') + ' ' + q);
      del.onclick = function () { removeRecent(q); };
      chip.appendChild(run1);
      chip.appendChild(del);
      recentBox.appendChild(chip);
    });
    if (list.length > 1) {
      var clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'clear';
      clear.textContent = t('clear');
      clear.onclick = function () { storeRecent([]); };
      recentBox.appendChild(clear);
    }
  }

  function run(q) {
    q = q.trim();
    if (!q) return;
    button.disabled = true;
    status.className = 'status';
    status.textContent = t('searching', { q: q });
    var dev = document.body.getAttribute('data-develop');
    results.innerHTML = '';
    results.appendChild(skeletonTable([t('thRepo'), t('thBranch'), t('thLastCommit'), t('thPr'), t('thReviews'), t('thInDev', { develop: dev }), t('thLocal')], [70, 80, 85, 60, 60, 70, 50], 3));
    var started = Date.now();
    share.hidden = true;
    smsg.textContent = '';
    fetch('/api/check?q=' + encodeURIComponent(q))
      .then(function (r) { return r.text().then(function (t) { return { ok: r.ok, text: t, found: Number(r.headers.get('X-Gpr-Found') || 0) }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(r.text);
        results.innerHTML = r.text;
        status.textContent = t('doneIn', { s: ((Date.now() - started) / 1000).toFixed(1) });
        if (r.found > 0) saveRecent(q); // only keep searches that found something
        lastQ = q;
        share.hidden = false;
        history.replaceState(null, '', '?q=' + encodeURIComponent(q));
      })
      .catch(function (err) {
        results.innerHTML = '';
        status.className = 'status error';
        status.textContent = err.message || String(err);
      })
      .then(function () { button.disabled = false; input.focus(); input.select(); });
  }

  form.addEventListener('submit', function (ev) { ev.preventDefault(); closeList(); run(input.value); });

  // Share the result: copy it for a chat, or download it as a page that works without gpr.
  var share = document.getElementById('share');
  var smsg = document.getElementById('smsg');
  var lastQ = '';
  function shareMsg(text, error) { smsg.className = error ? 'share-msg error' : 'share-msg'; smsg.textContent = text; }
  function shareData() {
    return fetch('/api/check/share?format=text&q=' + encodeURIComponent(lastQ), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : r.text().then(function (x) { throw new Error(x); }); });
  }
  function copyOld(d) {
    // Fallback for browsers without the async clipboard: copy a selection (keeps the links as rich text).
    var box = document.createElement('div');
    box.contentEditable = 'true';
    box.style.position = 'fixed'; box.style.left = '-9999px';
    box.innerHTML = d.html;
    document.body.appendChild(box);
    var range = document.createRange(); range.selectNodeContents(box);
    var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    sel.removeAllRanges(); box.remove();
    if (!ok) throw new Error('clipboard');
  }
  document.getElementById('scopy').onclick = function () {
    if (!lastQ) return;
    shareMsg('');
    var data = shareData();
    var done;
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      // Promises inside ClipboardItem keep the click's permission while the text is fetched.
      var item = new ClipboardItem({
        'text/html': data.then(function (d) { return new Blob([d.html], { type: 'text/html' }); }),
        'text/plain': data.then(function (d) { return new Blob([d.text], { type: 'text/plain' }); }),
      });
      done = navigator.clipboard.write([item]).catch(function () { return data.then(copyOld); });
    } else {
      done = data.then(copyOld);
    }
    done.then(function () { shareMsg(t('shareCopied')); })
      .catch(function (err) { shareMsg(t('shareCopyFailed', { e: err.message || String(err) }), true); });
  };
  document.getElementById('sdown').onclick = function () {
    if (!lastQ) return;
    shareMsg('');
    var a = document.createElement('a');
    a.href = '/api/check/share?format=page&theme=' + (document.documentElement.getAttribute('data-theme') || 'dark') + '&q=' + encodeURIComponent(lastQ);
    a.download = '';
    document.body.appendChild(a); a.click(); a.remove();
  };

  // Keep the server alive while this page is open (it may stop by itself once the page is closed).
  var beat = setInterval(function () { fetch('/api/ping', { cache: 'no-store' }).catch(function () {}); }, 20000);

  // Live link with the server: opening gitflow-pr again refreshes this tab instead of opening a new one,
  // and the tab comes back by itself when the server is started again.
  function flashTitle() {
    var original = 'gitflow-pr';
    var n = 0;
    var timer = setInterval(function () {
      document.title = (n % 2 === 0) ? '\u25CF gitflow-pr ' + t('updated') : original;
      if (++n > 10) { clearInterval(timer); document.title = original; }
    }, 600);
  }
  if (sessionStorage.getItem('gpr-flash')) { sessionStorage.removeItem('gpr-flash'); flashTitle(); }
  if (window.EventSource) {
    var lostConnection = false;
    var events = new EventSource('/api/events');
    events.addEventListener('reload', function () {
      try { sessionStorage.setItem('gpr-flash', '1'); } catch (e) { /* ignore */ }
      location.reload();
    });
    events.onerror = function () { lostConnection = true; };
    events.onopen = function () {
      if (lostConnection) {
        try { sessionStorage.setItem('gpr-flash', '1'); } catch (e) { /* ignore */ }
        location.reload();
      }
    };
  }
  document.getElementById('stop').onclick = function () { stopNow(); };
  function stopNow() {
    fetch('/api/stop', { method: 'POST', headers: { 'X-Gpr': '1' } }).catch(function () {}).then(function () {
      clearInterval(beat);
      document.body.innerHTML = '';
      var h = document.createElement('h1'); h.textContent = t('stopped');
      var p = document.createElement('p'); p.className = 'meta'; p.textContent = t('stoppedText', { cmd: 'gpr ui' });
      var b = document.createElement('button'); b.type = 'button'; b.className = 'restart'; b.textContent = t('restart');
      document.body.appendChild(h); document.body.appendChild(p); document.body.appendChild(b);
      // A small helper process holds the port now and answers these pings.
      // If gitflow-pr is started again some other way (the icon), come back to the page by itself.
      var keep = setInterval(function () {
        fetch('/api/ping', { cache: 'no-store' }).then(function (r) { return r.text(); })
          .then(function (s) { if (s === 'gitflow-pr') location.reload(); }).catch(function () {});
      }, 3000);
      b.onclick = function () {
        b.disabled = true; b.textContent = t('restarting');
        clearInterval(keep);
        fetch('/api/restart', { method: 'POST', headers: { 'X-Gpr': '1' } }).catch(function () {}).then(function () {
          var tries = 0;
          (function wait() {
            fetch('/', { cache: 'no-store' }).then(function (r) { if (r.ok) location.reload(); else throw new Error('not yet'); })
              .catch(function () {
                if (++tries < 60) setTimeout(wait, 500);
                else { b.disabled = false; b.textContent = t('restart'); p.textContent = t('restartFailed', { cmd: 'gpr ui' }); }
              });
          })();
        });
      };
    });
  }
  drawRecent();
  loadBranches(false);
  var start = new URLSearchParams(location.search).get('q');
  if (start) { input.value = start; run(start); }
})();
</script>
<script>
(function () {
  var JIRA = document.body.getAttribute('data-jira') || '';
  var tabs = document.querySelectorAll('.tabs button');
  function show(name) {
    ['check', 'run', 'release', 'sync', 'repos'].forEach(function (n) { document.getElementById('tab-' + n).hidden = n !== name; });
    for (var i = 0; i < tabs.length; i++) tabs[i].className = tabs[i].getAttribute('data-tab') === name ? 'on' : '';
    var box = document.getElementById({ run: 'uq', release: 'rv', sync: 'sgo', repos: 'pf' }[name] || 'q');
    if (box) box.focus();
    if (name === 'sync' && !syncLoaded) runSync();
    if (name === 'repos' && !reposLoaded) loadRepos();
    if (name === 'run') loadApps();
  }
  for (var i = 0; i < tabs.length; i++) {
    tabs[i].onclick = function () {
      var name = this.getAttribute('data-tab');
      history.replaceState(null, '', name === 'check' ? location.pathname + location.search : '#' + name);
      show(name);
    };
  }

  function el(tag, cls, text) {
    var x = document.createElement(tag);
    if (cls) x.className = cls;
    if (text != null) x.textContent = text;
    return x;
  }
  function keyLink(k) {
    if (!JIRA) return el('span', 'mono', k);
    var a = el('a', 'mono', k);
    a.href = JIRA + '/browse/' + encodeURIComponent(k);
    a.target = '_blank';
    return a;
  }
  var ACTION_COLORS = { 'create branch + PR': 'green', 'open PR': 'green', 'already done': 'blue', 'blocked': 'red', 'left out': 'yellow', 'no changes': 'gray', 'skip': 'gray' };

  var rf = document.getElementById('rf');
  var rv = document.getElementById('rv');
  var rgo = document.getElementById('rgo');
  var rpatch = document.getElementById('rpatch');
  var rstatus = document.getElementById('rstatus');
  var rplan = document.getElementById('rplan');

  function getJson(r) {
    return r.text().then(function (t) {
      if (!r.ok) throw new Error(t);
      return JSON.parse(t);
    });
  }

  rf.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var v = rv.value.trim();
    if (!v) return;
    rgo.disabled = true;
    rstatus.className = 'status';
    rstatus.textContent = t('analyzing', { b: 'release/' + v.replace(/^v/i, '') });
    rplan.innerHTML = '';
    fetch('/api/release/plan?v=' + encodeURIComponent(v) + (rpatch.checked ? '&patch=1' : ''))
      .then(getJson)
      .then(function (p) { rstatus.textContent = t('analysisTook', { s: p.seconds }); render(p); })
      .catch(function (err) { rstatus.className = 'status error'; rstatus.textContent = err.message; })
      .then(function () { rgo.disabled = false; });
  });

  function render(p) {
    rplan.innerHTML = '';
    rplan.appendChild(el('h1', null, p.branch));
    var meta = el('div', 'meta');
    rplan.appendChild(meta);
    if (p.warnings.length) {
      var n = el('div', 'notice');
      n.appendChild(el('strong', null, t('headsUp')));
      var ul = el('ul');
      p.warnings.forEach(function (w) { ul.appendChild(el('li', null, w)); });
      n.appendChild(ul);
      rplan.appendChild(n);
    }
    var candidates = p.plan.filter(function (r) { return r.candidate; });
    var boxes = [];
    var table = el('table');
    var head = el('tr');
    ['thInclude', 'thRepo', 'thAction', 'thDetails', 'thKeys', 'thPr'].forEach(function (h) { head.appendChild(el('th', null, t(h))); });
    var thead = el('thead'); thead.appendChild(head); table.appendChild(thead);
    var tbody = el('tbody');
    p.plan.forEach(function (r) {
      var tr = el('tr', r.candidate ? '' : 'empty');
      var c0 = el('td');
      if (r.candidate) {
        var cb = el('input'); cb.type = 'checkbox'; cb.checked = true; cb.title = t('includeTitle'); cb.className = 'rinc';
        cb.setAttribute('data-repo', r.name);
        cb.onchange = function () { tr.className = cb.checked ? '' : 'empty'; update(); };
        boxes.push({ box: cb, repo: r });
        c0.appendChild(cb);
      }
      tr.appendChild(c0);
      var c1 = el('td'); c1.appendChild(el('strong', null, r.name)); c1.appendChild(el('div', 'sub', r.full || '')); tr.appendChild(c1);
      var c2 = el('td'); c2.appendChild(el('span', 'pill ' + (r.error ? 'red' : ACTION_COLORS[r.action] || 'gray'), r.error ? t('actError') : t('act:' + r.action))); tr.appendChild(c2);
      tr.appendChild(el('td', r.error ? 'alert' : '', r.detail));
      var c4 = el('td');
      (r.keys || []).forEach(function (k, i) { if (i) c4.appendChild(document.createTextNode(', ')); c4.appendChild(keyLink(k)); });
      tr.appendChild(c4);
      var c5 = el('td');
      if (r.openPr) { var a = el('a', null, t('openPrLink')); a.href = r.openPr; a.target = '_blank'; c5.appendChild(a); }
      tr.appendChild(c5);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    rplan.appendChild(table);

    var keys = el('div', 'keys');
    rplan.appendChild(keys);
    if (!candidates.length) {
      meta.textContent = t('planMeta', { develop: p.develop, main: p.main, todo: 0, total: p.plan.length });
      rplan.appendChild(el('div', 'status', t('nothingToCreate')));
      return;
    }

    var box = el('div', 'confirm');
    var text = el('p');
    box.appendChild(text);
    var row = el('div', 'row');
    var input = el('input'); input.id = 'rconfirm'; input.placeholder = p.version; input.autocomplete = 'off';
    var btn = el('button', null, t('createRelease')); btn.id = 'rcreate'; btn.type = 'button'; btn.disabled = true;
    function selected() { return boxes.filter(function (b) { return b.box.checked; }).map(function (b) { return b.repo; }); }
    function refreshButton() { btn.disabled = !selected().length || input.value.trim() !== p.version; }
    input.oninput = refreshButton;
    input.onkeydown = function (ev) { if (ev.key === 'Enter' && !btn.disabled) btn.click(); };
    btn.onclick = function () {
      boxes.forEach(function (b) { b.box.disabled = true; });
      create(p, selected().map(function (r) { return r.name; }), input, btn, box, boxes);
    };
    row.appendChild(input); row.appendChild(btn); box.appendChild(row);
    rplan.appendChild(box);

    // Texts that depend on which repositories are ticked.
    function update() {
      var sel = selected();
      meta.textContent = t('planMeta', { develop: p.develop, main: p.main, todo: sel.length, total: p.plan.length }) +
        (sel.length < candidates.length ? ' · ' + t('selectedCount', { n: sel.length, total: candidates.length }) : '');
      var ks = [];
      sel.forEach(function (r) { (r.keys || []).forEach(function (k) { if (ks.indexOf(k) < 0) ks.push(k); }); });
      ks.sort();
      keys.innerHTML = '';
      if (ks.length) {
        keys.appendChild(el('strong', null, t('keysInRelease')));
        ks.forEach(function (k) { keys.appendChild(keyLink(k)); });
        keys.appendChild(el('div', 'sub', t('keysHint')));
      }
      text.textContent = sel.length
        ? t('confirmText', { b: p.branch, main: p.main, n: sel.length, v: p.version })
        : t('errNoneSelected');
      refreshButton();
    }
    update();
  }

  // Main -> develop tab
  var syncLoaded = false;
  var sgo = document.getElementById('sgo');
  var sstatus = document.getElementById('sstatus');
  var sresults = document.getElementById('sresults');
  sgo.onclick = function () { runSync(); };
  function runSync() {
    syncLoaded = true;
    sgo.disabled = true;
    sstatus.className = 'status';
    sstatus.textContent = t('syncChecking', { main: document.body.getAttribute('data-main'), develop: document.body.getAttribute('data-develop') });
    fetch('/api/sync', { cache: 'no-store' })
      .then(getJson)
      .then(renderSync)
      .catch(function (err) { sstatus.className = 'status error'; sstatus.textContent = err.message; })
      .then(function () { sgo.disabled = false; });
  }
  function renderSync(s) {
    sstatus.textContent = t('syncSummary', { n: s.pending, total: s.rows.length, main: s.main, develop: s.develop, s: s.seconds });
    sresults.innerHTML = '';
    var table = el('table');
    var head = el('tr');
    [t('thRepo'), t('thStatus'), t('thCommits', { main: s.main, develop: s.develop }), t('thBackPr', { develop: s.develop })]
      .forEach(function (h) { head.appendChild(el('th', null, h)); });
    var thead = el('thead'); thead.appendChild(head); table.appendChild(thead);
    var tbody = el('tbody');
    s.rows.forEach(function (r) {
      var tr = el('tr', r.ahead || r.error ? '' : 'empty');
      var c1 = el('td'); c1.appendChild(el('strong', null, r.name)); c1.appendChild(el('div', 'sub', r.full || '')); tr.appendChild(c1);
      var c2 = el('td');
      if (r.error) c2.appendChild(el('span', 'pill red', r.error));
      else if (!r.ahead) c2.appendChild(el('span', 'pill green', t('syncUpToDate')));
      else c2.appendChild(el('span', 'pill yellow', t('syncAhead', { n: r.ahead, develop: s.develop })));
      tr.appendChild(c2);
      var c3 = el('td');
      (r.commits || []).forEach(function (c) {
        var line = el('div', c.merge ? 'sub' : '');
        var a = el('a', 'mono', c.sha.slice(0, 7)); a.href = c.url; a.target = '_blank';
        line.appendChild(a);
        line.appendChild(document.createTextNode(' ' + String(c.date || '').slice(0, 10) + ' · ' + c.author + ': ' + c.msg + ' '));
        (c.keys || []).forEach(function (k) { line.appendChild(keyLink(k)); line.appendChild(document.createTextNode(' ')); });
        if (c.merge) line.appendChild(el('span', 'pill gray', t('syncMerge')));
        c3.appendChild(line);
      });
      if (r.commits && r.commits.length < r.ahead) c3.appendChild(el('div', 'sub', t('syncMore', { n: r.ahead - r.commits.length })));
      tr.appendChild(c3);
      var c4 = el('td');
      if (r.ahead && !r.error) {
        if (r.prs.length) {
          r.prs.forEach(function (p) {
            var d = el('div');
            var a = el('a', null, '#' + p.number); a.href = p.url; a.target = '_blank';
            d.appendChild(a); d.appendChild(el('span', 'sub', ' ' + p.head));
            c4.appendChild(d);
          });
        } else {
          c4.appendChild(el('span', 'pill red', t('syncNoPr', { develop: s.develop })));
          var d2 = el('div');
          var o = el('a', null, t('syncOpenPr')); o.href = r.compareUrl; o.target = '_blank';
          d2.appendChild(o); c4.appendChild(d2);
        }
      }
      tr.appendChild(c4);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    sresults.appendChild(table);
  }
  // Repositories tab: pick the repositories to work with, straight from GitHub.
  var reposLoaded = false;
  var pf = document.getElementById('pf');
  var plist = document.getElementById('plist');
  var pstatus = document.getElementById('pstatus');
  var psave = document.getElementById('psave');
  var allRepos = [];
  var chosen = {};
  function loadRepos() {
    reposLoaded = true;
    pstatus.className = 'status';
    pstatus.textContent = t('reposLoading');
    fetch('/api/repos', { cache: 'no-store' })
      .then(getJson)
      .then(function (d) {
        allRepos = d.all;
        chosen = {};
        d.selected.forEach(function (f) { chosen[f.toLowerCase()] = true; });
        pstatus.textContent = t('reposSavedIn', { file: d.file });
        drawRepos();
      })
      .catch(function (err) { pstatus.className = 'status error'; pstatus.textContent = err.message; });
  }
  function shown() {
    var q = pf.value.trim().toLowerCase();
    return allRepos.filter(function (r) {
      var on = chosen[r.full.toLowerCase()];
      if (r.archived && !on) return false;
      return !q || r.full.toLowerCase().indexOf(q) >= 0;
    });
  }
  function countChosen() { return Object.keys(chosen).filter(function (k) { return chosen[k]; }).length; }
  function drawRepos() {
    plist.innerHTML = '';
    var list = shown();
    var owner = null;
    var grid = null;
    list.forEach(function (r) {
      var o = r.full.split('/')[0];
      if (o !== owner) {
        owner = o;
        plist.appendChild(el('div', 'owner', o));
        grid = el('div', 'repo-grid');
        plist.appendChild(grid);
      }
      var on = Boolean(chosen[r.full.toLowerCase()]);
      var label = el('label', on ? 'on' : '');
      var cb = el('input'); cb.type = 'checkbox'; cb.checked = on;
      cb.onchange = function () { chosen[r.full.toLowerCase()] = cb.checked; label.className = cb.checked ? 'on' : ''; counter(); };
      label.appendChild(cb);
      label.appendChild(el('span', null, r.full.split('/')[1]));
      if (r.private) label.appendChild(el('span', 'pill gray', t('reposPrivate')));
      if (r.archived) label.appendChild(el('span', 'pill yellow', t('reposArchived')));
      label.appendChild(el('span', 'when', String(r.pushed || '').slice(0, 10)));
      grid.appendChild(label);
    });
    if (!list.length) plist.appendChild(el('div', 'sub', t('reposNone')));
    counter();
  }
  function counter() { psave.textContent = t('reposSave') + ' (' + countChosen() + ')'; }
  pf.addEventListener('input', drawRepos);
  document.getElementById('pall').onclick = function () { shown().forEach(function (r) { chosen[r.full.toLowerCase()] = true; }); drawRepos(); };
  document.getElementById('pnone').onclick = function () { shown().forEach(function (r) { chosen[r.full.toLowerCase()] = false; }); drawRepos(); };
  function saveRepos(list) {
    psave.disabled = true;
    fetch('/api/repos', { method: 'POST', headers: { 'X-Gpr': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ repos: list }) })
      .then(getJson)
      .then(function () { location.hash = '#repos'; location.reload(); })
      .catch(function (err) { pstatus.className = 'status error'; pstatus.textContent = err.message; psave.disabled = false; });
  }
  psave.onclick = function () {
    var list = allRepos.filter(function (r) { return chosen[r.full.toLowerCase()]; }).map(function (r) { return r.full; });
    if (!list.length) { pstatus.className = 'status error'; pstatus.textContent = t('errNoneSelected'); return; }
    saveRepos(list);
  };
  document.getElementById('pfolder').onclick = function () { saveRepos([]); };

  if (location.hash === '#release') show('release');
  if (location.hash === '#sync') show('sync');
  if (location.hash === '#run') show('run');
  if (location.hash === '#repos' || document.body.getAttribute('data-repos') === '0') show('repos');

  // Run locally tab: switch the clones to an issue's branch and start the apps.
  var uf = document.getElementById('uf');
  var uq = document.getElementById('uq');
  var ugo = document.getElementById('ugo');
  var lastApps = [];
  var ustatus = document.getElementById('ustatus');
  var uresults = document.getElementById('uresults');
  var uapps = document.getElementById('uapps');
  var appsTimer = null;
  // Shared values (run.vars), such as the API address and the tenant: change them without editing the apps.
  var varsLoaded = false;
  function loadVars() {
    fetch('/api/run/vars', { cache: 'no-store' })
      .then(getJson)
      .then(drawVars)
      .catch(function () { varsLoaded = false; });
  }
  function drawVars(info) {
    var box = document.getElementById('uvarsbox');
    var root = document.getElementById('uvars');
    var keys = Object.keys(info.vars || {});
    box.hidden = !keys.length;
    document.getElementById('uvarssum').textContent = t('runVars') + ': ' + keys.map(function (k) { return info.vars[k]; }).join(' · ');
    root.innerHTML = '';
    if (!keys.length) return;
    var inputs = {};
    var presets = Object.keys(info.presets || {});
    if (presets.length) {
      var pr = el('div', 'run-presets');
      pr.appendChild(document.createTextNode(t('runPresets') + ' '));
      presets.forEach(function (p) {
        var b = el('button', null, p); b.type = 'button';
        b.onclick = function () {
          var v = info.presets[p];
          Object.keys(v).forEach(function (k) { if (inputs[k]) inputs[k].value = v[k]; });
        };
        pr.appendChild(b);
      });
      root.appendChild(pr);
    }
    var grid = el('div', 'run-vars');
    keys.forEach(function (k) {
      var lab = el('label'); lab.appendChild(el('strong', null, k));
      var used = (info.usedBy && info.usedBy[k]) || [];
      lab.appendChild(el('div', 'sub', used.length ? t('runVarUsedBy', { list: used.join(', ') }) : t('runVarUnused')));
      var inp = el('input', 'mono'); inp.type = 'text'; inp.value = info.vars[k]; inp.spellcheck = false;
      lab.htmlFor = inp.id = 'uvar-' + k;
      inputs[k] = inp;
      grid.appendChild(lab); grid.appendChild(inp);
    });
    root.appendChild(grid);
    var save = el('button', null, t('runVarsSave')); save.type = 'button';
    var st = el('span', 'sub'); st.style.marginLeft = '10px';
    save.onclick = function () {
      var vals = {};
      keys.forEach(function (k) { vals[k] = inputs[k].value; });
      save.disabled = true; st.textContent = t('runVarsSaving');
      fetch('/api/run/vars', { method: 'POST', headers: { 'X-Gpr': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ vars: vals }) })
        .then(getJson)
        .then(function (res) {
          save.disabled = false;
          if (!res.changed.length) { st.textContent = t('runVarsSame'); return; }
          var bad = (res.restarted || []).filter(function (x) { return x.error || x.warning; });
          st.textContent = bad.length
            ? bad.map(function (x) { return x.name + ': ' + (x.error || x.warning); }).join(' · ')
            : (res.restarted && res.restarted.length ? t('runVarsRestarted', { list: res.restarted.map(function (x) { return x.name; }).join(', ') }) : t('runVarsSaved'));
          info.vars = Object.assign({}, info.vars, vals);
          document.getElementById('uvarssum').textContent = t('runVars') + ': ' + keys.map(function (k) { return info.vars[k]; }).join(' · ');
          lastAppsJson = ''; loadApps();
        })
        .catch(function (err) { save.disabled = false; st.textContent = err.message; });
    };
    var row = el('div'); row.appendChild(save); row.appendChild(st);
    root.appendChild(row);
  }
  function loadApps() {
    if (!varsLoaded) { varsLoaded = true; loadVars(); }
    fetch('/api/run/status', { cache: 'no-store' })
      .then(getJson)
      .then(drawApps)
      .catch(function () { /* the next round tries again */ });
    if (!appsTimer) appsTimer = setInterval(function () {
      if (!document.getElementById('tab-run').hidden) loadApps();
    }, 5000);
  }
  var lastAppsJson = '';
  function drawApps(list) {
    // Redraw only when something changed, so a click on a link is not lost.
    var json = JSON.stringify(list);
    if (json === lastAppsJson) return;
    lastAppsJson = json;
    lastApps = list;
    uapps.innerHTML = '';
    if (!list.length) { uapps.appendChild(el('div', 'sub', t('runNoApps'))); return; }
    var table = el('table');
    var head = el('tr');
    [t('runThApp'), t('runThAddress'), t('thStatus'), ''].forEach(function (h) { head.appendChild(el('th', null, h)); });
    var thead = el('thead'); thead.appendChild(head); table.appendChild(thead);
    var tbody = el('tbody');
    list.forEach(function (a) {
      var tr = el('tr');
      var c1 = el('td'); c1.appendChild(el('strong', null, a.name)); c1.appendChild(el('div', 'sub', a.repo || '')); tr.appendChild(c1);
      var c2 = el('td');
      if (a.url) { var l = el('a', 'mono', a.url); l.href = a.url; l.target = '_blank'; c2.appendChild(l); }
      tr.appendChild(c2);
      var c3 = el('td');
      if (a.running === true) c3.appendChild(el('span', 'pill green', t('runRunning')));
      else if (a.running === false) c3.appendChild(el('span', 'pill gray', t('runStopped')));
      tr.appendChild(c3);
      var c4 = el('td');
      if (a.running === true) {
        var b = el('a', null, t('runStop')); b.style.cursor = 'pointer';
        b.onclick = function () { stopApps([a.name]); };
        c4.appendChild(b);
        c4.appendChild(document.createTextNode(' · '));
        var lg = el('a', null, t('runLog')); lg.style.cursor = 'pointer';
        lg.onclick = function () { showLog(a.name); };
        c4.appendChild(lg);
      } else if (a.running === false) {
        var up = el('a', null, t('runUp')); up.style.cursor = 'pointer'; up.title = t('runUpTitle');
        up.onclick = function () { upApps([a.name]); };
        c4.appendChild(up);
      }
      tr.appendChild(c4);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    uapps.appendChild(table);
  }
  var logName = '';
  var logTimer = null;
  function showLog(name) {
    logName = name;
    fetch('/api/run/log?name=' + encodeURIComponent(name), { cache: 'no-store' })
      .then(getJson)
      .then(function (l) {
        var box = document.getElementById('ulog');
        box.innerHTML = '';
        var h = el('h2', 'run-apps-title', t('runLogOf', { name: l.name }) + ' ');
        var close = el('a', null, t('runLogClose')); close.style.cursor = 'pointer'; close.style.fontSize = '13px'; close.style.fontWeight = 'normal';
        close.onclick = function () { logName = ''; box.innerHTML = ''; };
        h.appendChild(close);
        box.appendChild(h);
        box.appendChild(el('div', 'sub', l.file));
        var pre = el('pre', 'run-log', l.lines.join('\\n') || t('runLogEmpty'));
        box.appendChild(pre);
        pre.scrollTop = pre.scrollHeight;
      })
      .catch(function (err) { ustatus.className = 'status error'; ustatus.textContent = err.message; });
    if (!logTimer) logTimer = setInterval(function () {
      if (logName && !document.getElementById('tab-run').hidden) showLog(logName);
    }, 3000);
  }
  function upApps(names) {
    ustatus.className = 'status';
    ustatus.textContent = t('runStarting');
    uresults.innerHTML = '';
    fetch('/api/run/up', { method: 'POST', headers: { 'X-Gpr': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ names: names }) })
      .then(getJson)
      .then(function (started) { ustatus.textContent = ''; drawRun({ rows: [], started: started, base: '', changed: true, up: true }); loadApps(); })
      .catch(function (err) { ustatus.className = 'status error'; ustatus.textContent = err.message; });
  }
  // Placeholder rows while the clones are fetched and switched.
  function skeleton(n) {
    var table = el('table');
    var head = el('tr');
    [t('thRepo'), t('runThBranch'), t('thStatus')].forEach(function (h) { head.appendChild(el('th', null, h)); });
    var thead = el('thead'); thead.appendChild(head); table.appendChild(thead);
    var tbody = el('tbody');
    for (var i = 0; i < n; i++) {
      var tr = el('tr', 'skel-row');
      [40, 55, 25].forEach(function (w) { var td = el('td'); var a = el('span', 'skel'); a.style.width = w + '%'; td.appendChild(a); td.appendChild(el('span', 'skel')); tr.appendChild(td); });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    return table;
  }
  function runLocal(body, label) {
    ugo.disabled = true;
    ustatus.className = 'status';
    ustatus.textContent = label;
    uresults.innerHTML = '';
    uresults.appendChild(skeleton(3));
    var started = Date.now();
    fetch('/api/run', { method: 'POST', headers: { 'X-Gpr': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(getJson)
      .then(function (res) {
        ustatus.textContent = t('doneIn', { s: ((Date.now() - started) / 1000).toFixed(1) });
        uresults.innerHTML = '';
        drawRun(res);
        loadApps();
      })
      .catch(function (err) { uresults.innerHTML = ''; ustatus.className = 'status error'; ustatus.textContent = err.message; })
      .then(function () { ugo.disabled = false; });
  }
  function drawRun(res) {
    var hit = res.rows.filter(function (r) { return r.changed || !r.ok; });
    var cloud = res.rows.filter(function (r) { return r.cloud && r.hasBranch; });
    var rest = res.rows.filter(function (r) { return hit.indexOf(r) < 0 && cloud.indexOf(r) < 0; });
    if (res.reset) {
      uresults.appendChild(el('div', 'notice', t('runResetDone', { base: res.base })));
    } else if (!res.changed && !res.up) {
      uresults.appendChild(el('div', 'notice', cloud.length ? t('runOnlyCloud', { q: res.query }) : t('runNoBranch', { q: res.query })));
    }
    if (!res.up && (hit.length || cloud.length)) {
      // As in the Branches tab: the repositories on the issue's branch first, the others in one line.
      var table = el('table');
      var head = el('tr');
      [t('thRepo'), t('runThBranch'), t('thStatus')].forEach(function (h) { head.appendChild(el('th', null, h)); });
      var thead = el('thead'); thead.appendChild(head); table.appendChild(thead);
      var tbody = el('tbody');
      hit.concat(cloud).forEach(function (r) {
        var tr = el('tr', r.changed ? 'run-hit' : '');
        var c1 = el('td'); c1.appendChild(el('strong', null, r.name)); c1.appendChild(el('div', 'sub', r.full || '')); tr.appendChild(c1);
        var c2 = el('td'); c2.appendChild(el('span', 'mono', r.branch + (r.sha ? ' ' + r.sha : ''))); tr.appendChild(c2);
        var c3 = el('td');
        if (!r.ok) c3.appendChild(el('span', 'pill red', r.error));
        else if (r.cloud) { c3.appendChild(el('span', 'pill blue', t('runCloud'))); c3.appendChild(el('div', 'sub', t('runCloudHint', { b: r.issueBranch }))); }
        else {
          c3.appendChild(el('span', 'pill green', t('runChanged')));
          if (r.apps && r.apps.length) c3.appendChild(el('div', 'sub', t('runAppsOf', { list: r.apps.join(', ') })));
        }
        if (r.others && r.others.length) c3.appendChild(el('div', 'sub', t('runAlso', { b: r.others.join(', ') })));
        tr.appendChild(c3);
        tbody.appendChild(tr);
      });
      if (rest.length) {
        var tr2 = el('tr', 'empty');
        var td = el('td', null, t('runRest', { base: res.base, list: rest.map(function (r) { return r.name; }).join(', ') }));
        td.colSpan = 3; tr2.appendChild(td); tbody.appendChild(tr2);
      }
      table.appendChild(tbody);
      uresults.appendChild(table);
    } else if (!res.up && rest.length && res.reset) {
      uresults.appendChild(el('div', 'sub', rest.map(function (r) { return r.name; }).join(', ')));
    }
    if (res.started && res.started.length) {
      var list = el('ul', 'results-list');
      res.started.forEach(function (s) {
        var li = el('li');
        li.appendChild(el('strong', null, s.name + ': '));
        if (s.noPort) {
          // Every port is taken: offer to stop one of the running apps and start this one in its place.
          li.appendChild(el('span', 'alert', t('runNoPort') + ' '));
          (s.busy || []).forEach(function (b, i) {
            if (i) li.appendChild(document.createTextNode(' · '));
            var sw = el('a', null, t('runSwap', { stop: b })); sw.style.cursor = 'pointer';
            sw.onclick = function () { swapApps(b, s.name); };
            li.appendChild(sw);
          });
        } else if (s.error) li.appendChild(el('span', 'alert', s.error));
        else if (s.warning) li.appendChild(el('span', 'alert', s.warning));
        else {
          var a = el('a', null, s.url || t('runStarted')); a.href = s.url || '#'; a.target = '_blank'; li.appendChild(a);
          li.appendChild(el('span', 'sub', ' ' + (s.restarted ? t('runRestarted') + ' ' : '') + (s.installed ? t('runInstalled') : '')));
        }
        list.appendChild(li);
      });
      uresults.appendChild(list);
      uresults.appendChild(el('div', 'sub', t('runStopHint2')));
    } else if (res.changed && !res.reset) {
      uresults.appendChild(el('div', 'sub', t('runNothingToStart')));
    }
  }
  function swapApps(stop, up) {
    ustatus.className = 'status';
    ustatus.textContent = t('runStopping');
    fetch('/api/run/stop', { method: 'POST', headers: { 'X-Gpr': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ names: [stop] }) })
      .then(getJson)
      .then(function () { upApps([up]); })
      .catch(function (err) { ustatus.className = 'status error'; ustatus.textContent = err.message; });
  }
  function stopApps(names) {
    ustatus.className = 'status';
    ustatus.textContent = t('runStopping');
    fetch('/api/run/stop', { method: 'POST', headers: { 'X-Gpr': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ names: names || [] }) })
      .then(getJson)
      .then(function (res) {
        var bad = res.filter(function (x) { return !x.ok; });
        ustatus.className = bad.length ? 'status error' : 'status';
        ustatus.textContent = bad.length ? bad.map(function (x) { return x.name + ': ' + x.error; }).join(' · ') : t('runStoppedN', { n: res.length });
        loadApps();
      })
      .catch(function (err) { ustatus.className = 'status error'; ustatus.textContent = err.message; });
  }
  document.getElementById('ustopall').onclick = function () { stopApps([]); };
  uf.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var q = uq.value.trim();
    if (!q) return;
    runLocal({ q: q }, t('runWorking', { q: q }));
  });
  // "Run locally" link on a search result: opens this tab with the issue filled in.
  document.addEventListener('click', function (ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest('a[data-run]') : null;
    if (!a) return;
    ev.preventDefault();
    ev.stopPropagation();
    uq.value = a.getAttribute('data-run');
    history.replaceState(null, '', '#run');
    show('run');
    if (!ugo.disabled) { if (uf.requestSubmit) uf.requestSubmit(); else ugo.click(); }
  }, true);
  document.getElementById('ureset').onclick = function () { runLocal({ reset: true }, t('runResetting')); };

  function create(p, repos, input, btn, box, boxes) {
    btn.disabled = true; input.disabled = true;
    rstatus.className = 'status';
    rstatus.textContent = t('creating', { b: p.branch });
    fetch('/api/release/create', {
      method: 'POST',
      headers: { 'X-Gpr': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: p.version, allowPatch: rpatch.checked, repos: repos })
    })
      .then(getJson)
      .then(function (res) {
        var ok = res.results.filter(function (x) { return x.ok; }).length;
        rstatus.textContent = t('prsOpened', { n: ok }) + (ok < res.results.length ? t('someFailed') : '');
        var list = el('ul', 'results-list');
        res.results.forEach(function (x) {
          var li = el('li');
          li.appendChild(el('strong', null, x.name + ': '));
          if (x.ok) { var a = el('a', null, x.url || 'pull request'); a.href = x.url; a.target = '_blank'; li.appendChild(a); }
          else li.appendChild(el('span', 'alert', x.error));
          list.appendChild(li);
        });
        box.appendChild(list);
        box.appendChild(el('div', 'sub', t('nextSteps', { main: p.main, tag: p.tagPrefix + p.version })));
      })
      .catch(function (err) {
        rstatus.className = 'status error'; rstatus.textContent = err.message;
        btn.disabled = false; input.disabled = false;
        boxes.forEach(function (b) { b.box.disabled = false; });
      });
  }
})();
</script>
</body>
</html>`;
}

// All branch names of every repository, for the search box suggestions. Cached for a minute.
let branchCache = { at: 0, data: null, pending: null };
const KEY_IN_NAME = /[A-Z][A-Z0-9]+-\d+/g;

function loadBranches(opts, force) {
  if (!force && branchCache.data && Date.now() - branchCache.at < 60000) return Promise.resolve(branchCache.data);
  if (branchCache.pending) return branchCache.pending;
  branchCache.pending = (async () => {
    const { repos } = await u.listRepos(opts);
    const lists = await u.pool(repos, opts.parallel, async (repo) => {
      const r = await u.exec('gh', ['api', `repos/${repo.full}/branches?per_page=100`, '--paginate', '--jq', '.[].name']);
      return r.ok ? r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
    });
    const byName = new Map();
    lists.forEach((names, i) => {
      for (const n of Array.isArray(names) ? names : []) {
        if (!byName.has(n)) byName.set(n, []);
        byName.get(n).push(repos[i].name);
      }
    });
    const branches = [...byName].map(([name, inRepos]) => ({ name, repos: inRepos.sort() }));
    const byKey = new Map();
    for (const b of branches) {
      for (const k of b.name.toUpperCase().match(KEY_IN_NAME) || []) {
        if (!byKey.has(k)) byKey.set(k, new Set());
        byKey.get(k).add(b.name);
      }
    }
    const keys = [...byKey].map(([key, names]) => ({ key, branches: [...names].sort() }));
    const data = { branches, keys, repos: repos.length, at: new Date().toISOString() };
    branchCache = { at: Date.now(), data, pending: null };
    return data;
  })().catch((err) => {
    branchCache.pending = null;
    throw err;
  });
  return branchCache.pending;
}

function listen(server, port, tries) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      if (err.code === 'EADDRINUSE' && tries > 0) resolve(listen(server, port + 1, tries - 1));
      else reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve(port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

// Is a gitflow-pr server already answering on this port?
// After "stop" the helper in waker.js holds the port: ask it to let go.
function alreadyRunning(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/ping', timeout: 1500 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        if (body !== 'stopped') { resolve(body === 'gitflow-pr'); return; }
        const quit = http.request({ host: '127.0.0.1', port, path: '/api/quit', method: 'POST', headers: { 'X-Gpr': '1' }, timeout: 1500 }, (r) => { r.resume(); r.on('end', () => setTimeout(() => resolve(false), 300)); });
        quit.on('error', () => resolve(false));
        quit.on('timeout', () => { quit.destroy(); resolve(false); });
        quit.end();
      });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

// Without a terminal window there is nowhere to print errors, so show them in the browser.
function showErrorPage(message) {
  const e = u.escapeHtml;
  const file = path.join(os.tmpdir(), 'gitflow-pr-error.html');
  const lang = i18n.envLang();
  const hint = e(i18n.t(lang, 'startFailedHint', { cmd: '\u0001' })).replace('\u0001', '<span class="mono">gpr ui</span>');
  fs.writeFileSync(file, `<!DOCTYPE html><html lang="${lang === 'pt' ? 'pt-BR' : 'en'}" data-theme="dark"><head><meta charset="utf-8"><title>gitflow-pr</title>${u.FAVICON_TAG}<style>${check.CSS}</style></head><body>
<h1>${e(i18n.t(lang, 'startFailed'))}</h1>
<div class="notice">${e(message)}</div>
<p class="meta">${hint}</p>
</body></html>`, 'utf8');
  u.openInBrowser(file);
}

async function main(argv) {
  const { opts } = u.parseArgs(argv, check.commonSpec({ number: { port: 4517 }, boolean: ['noOpen', 'autoStop'] }));
  if (opts.help) { console.log(HELP); return 0; }
  uiArgv = argv.slice();
  try {
    return await serve(opts);
  } catch (err) {
    if (opts.autoStop) showErrorPage(err && err.message ? err.message : String(err));
    throw err;
  }
}

// The arguments gpr ui was started with, to start it again the same way.
let uiArgv = [];

// Keeps the port after "stop" so the page can offer to start gitflow-pr again.
function startWaker(port) {
  try {
    const child = spawn(process.execPath, [path.join(__dirname, 'waker.js'), String(port), JSON.stringify(uiArgv)], {
      detached: true, stdio: 'ignore', windowsHide: true,
    });
    child.unref();
  } catch (err) { /* the page still says how to start it by hand */ }
}

let creating = false;
let running = false;

async function safeRepos(opts) {
  try { return await u.listRepos(opts); } catch (err) { return { base: opts.path, repos: [], source: 'folder', error: err.message }; }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 10000) { reject(new Error('Request too large')); req.destroy(); }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

// What the page needs from a release plan (no internal fields such as commit SHAs).
function planSummary(p, lang) {
  return {
    version: p.version,
    branch: p.branch,
    develop: p.develop,
    main: p.main,
    tagPrefix: p.tagPrefix,
    seconds: p.seconds,
    warnings: p.warningMsgs.map((m) => i18n.say(lang, m)),
    keys: p.keys,
    todoCount: p.todo.length,
    plan: p.plan.map((r) => ({
      name: r.name, full: r.full, action: r.action, detail: r.detailMsg ? i18n.say(lang, r.detailMsg) : r.detail,
      keys: r.keys || [], openPr: r.openPr || null, error: r.error || null, candidate: Boolean(r.candidate),
    })),
  };
}

let lastSeen = Date.now();
let pageOpened = false;
let stop = () => {};
const pages = new Set(); // open pages, connected to /api/events
// The last search of the Branches tab, kept so Copy and Download share exactly what is on the screen.
let lastSearch = null;
const SHARE_KEEP_MS = 30 * 60 * 1000;
async function searchBranches(q, reuse) {
  const queries = [...new Set(check.split([q || '']))];
  if (!queries.length) throw i18n.fail('errTypeQuery');
  if (queries.length > 20) throw i18n.fail('errTooMany');
  const key = queries.join(' ');
  if (reuse && lastSearch && lastSearch.key === key && Date.now() - lastSearch.at < SHARE_KEEP_MS) return lastSearch;
  const { repos } = await u.listRepos(currentOpts); // picks up new clones without a restart
  const sections = await u.pool(queries, 3, (one) => check.gather(one, repos, currentOpts));
  const failed = sections.find((s) => !s || s.error);
  if (failed) throw failed && failed.error ? new Error(failed.error) : i18n.fail('errSearch');
  lastSearch = { key, queries, sections, at: Date.now() };
  return lastSearch;
}
let currentOpts = null;

function broadcastReload() {
  for (const res of pages) {
    try { res.write('event: reload\ndata: 1\n\n'); } catch { /* closed */ }
  }
  return pages.size;
}

// Asks a running server to refresh its open pages. Returns how many pages it refreshed, or -1.
function askToRefresh(port) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/open', method: 'POST', headers: { 'X-Gpr': '1' }, timeout: 2000 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve(Number(body) >= 0 ? Number(body) : -1));
    });
    req.on('error', () => resolve(-1));
    req.on('timeout', () => { req.destroy(); resolve(-1); });
    req.end();
  });
}

async function serve(opts) {
  opts.prefixList = check.prefixList(opts.prefixes);
  currentOpts = opts;

  // A second launch (for example, a second double click on the icon) just reopens the page.
  if (await alreadyRunning(opts.port)) {
    const address = `http://127.0.0.1:${opts.port}`;
    const refreshed = opts.noOpen ? 0 : await askToRefresh(opts.port);
    if (refreshed > 0) {
      console.log(`gitflow-pr is already running at ${address}; refreshed the open page.`);
    } else {
      console.log(`gitflow-pr is already running at ${address}`);
      if (!opts.noOpen) u.openUrl(address);
    }
    return 0;
  }

  await u.preflight();
  // With no repositories yet, the page still opens, on the Repositories tab, to pick them from GitHub.
  const first = await safeRepos(opts);

  const server = http.createServer(async (req, res) => {
    // Only answer requests addressed to this computer (blocks DNS rebinding from web pages).
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (host !== '127.0.0.1' && host !== 'localhost') {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    lastSeen = Date.now();
    try {
      if (req.method === 'GET' && url.pathname === '/favicon.ico') {
        // For browsers that ask for /favicon.ico directly (and for bookmarks).
        res.writeHead(200, { 'Content-Type': 'image/x-icon', 'Cache-Control': 'max-age=86400' });
        res.end(fs.readFileSync(path.join(__dirname, '..', 'assets', 'gitflow-pr.ico')));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/ping') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end('gitflow-pr');
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        res.write('retry: 1000\n\n'); // reconnect quickly after a restart
        pages.add(res);
        pageOpened = true;
        const keepAlive = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } }, 15000);
        req.on('close', () => { clearInterval(keepAlive); pages.delete(res); });
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/open') {
        if (req.headers['x-gpr'] !== '1') {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(String(broadcastReload()));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/stop') {
        // The custom header can't be sent by other web sites without a CORS preflight, which we never allow.
        if (req.headers['x-gpr'] !== '1') {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('stopped');
        console.log('Stopped from the page.');
        startWaker(opts.port);
        setTimeout(stop, 100);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/') {
        pageOpened = true;
        const info = await safeRepos(opts);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(page(info, opts.develop, release.releaseOptions({ develop: opts.develop }).main, check.jiraBase(opts), i18n.reqLang(req)));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/repos') {
        const [all, current] = await Promise.all([u.githubRepos(), safeRepos(opts)]);
        // Start from what is in use now (the saved list, or the clones in the folder).
        const selected = current.repos.map((r) => r.full);
        const known = new Set(all.map((r) => r.full.toLowerCase()));
        for (const full of selected) if (!known.has(full.toLowerCase())) all.push({ full, private: null, archived: false, pushed: '' });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ all, selected, source: current.source, file: u.configFile() }));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/repos') {
        if (req.headers['x-gpr'] !== '1') {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }
        const body = JSON.parse((await readBody(req)) || '{}');
        const saved = u.saveRepoList(Array.isArray(body.repos) ? body.repos : []);
        branchCache = { at: 0, data: null, pending: null };
        console.log(u.color.gray(`  repositories: ${saved.repos.length ? saved.repos.join(', ') : 'clones in ' + opts.path}`));
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(saved));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/sync') {
        const lang = i18n.reqLang(req);
        const so = sync.syncOptions({ develop: opts.develop, parallel: opts.parallel });
        const { repos } = await u.listRepos(opts);
        const result = await sync.checkSync(repos, so);
        for (const r of result.rows) if (r.errorMsg) r.error = i18n.say(lang, r.errorMsg);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(result));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/release/plan') {
        const ro = release.releaseOptions({ develop: opts.develop, parallel: opts.parallel, allowPatch: url.searchParams.get('patch') === '1' });
        const version = release.checkVersion(url.searchParams.get('v'), ro);
        const { repos } = await u.listRepos(opts);
        const planned = await release.planRelease(version, repos, ro);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(planSummary(planned, i18n.reqLang(req))));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/release/create') {
        if (req.headers['x-gpr'] !== '1') {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }
        if (creating) throw i18n.fail('errBusy');
        creating = true;
        try {
          const body = JSON.parse((await readBody(req)) || '{}');
          if (!Array.isArray(body.repos) || !body.repos.length) throw i18n.fail('errNoneSelected');
          const ro = release.releaseOptions({ develop: opts.develop, parallel: opts.parallel, allowPatch: Boolean(body.allowPatch), only: body.repos.map(String) });
          const version = release.checkVersion(body.version, ro);
          const { repos } = await u.listRepos(opts);
          // Plan again right before creating, so nothing stale is used.
          const planned = await release.planRelease(version, repos, ro);
          if (!planned.todo.length) throw i18n.fail('errNothingNow');
          console.log(`  creating ${planned.branch} in ${planned.todo.length} repositories`);
          const results = await release.createRelease(planned, ro);
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          const lang = i18n.reqLang(req);
          res.end(JSON.stringify({
            version,
            results: results.map((x) => ({ name: x.name, ok: x.ok, url: x.url, error: x.errorMsg ? i18n.say(lang, x.errorMsg) : x.error })),
          }));
        } finally {
          creating = false;
        }
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/run/vars') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(run.varsInfo(opts)));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/run/vars') {
        if (req.headers['x-gpr'] !== '1') {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }
        const body = JSON.parse((await readBody(req)) || '{}');
        const saved = run.setVars(opts, body.vars || {});
        // The apps that use a changed value and are running now are restarted with it.
        const status = await run.appStatus(opts);
        const running = saved.apps.filter((n) => status.some((s) => s.name === n && s.running));
        const restarted = running.length ? await run.startNamed(opts, running) : [];
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ...saved, restarted }));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/run/status') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(await run.appStatus(opts)));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/run/log') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(run.readLog(opts, url.searchParams.get('name') || '')));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/run/up') {
        if (req.headers['x-gpr'] !== '1') {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }
        const body = JSON.parse((await readBody(req)) || '{}');
        const names = Array.isArray(body.names) ? body.names.map(String) : [];
        if (!names.length) throw i18n.fail('errTypeQuery');
        const started = await run.startNamed(opts, names);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(started));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/run/stop') {
        if (req.headers['x-gpr'] !== '1') {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }
        const body = JSON.parse((await readBody(req)) || '{}');
        const done = await run.stopApps(opts, Array.isArray(body.names) ? body.names.map(String) : []);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(done));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/run') {
        if (req.headers['x-gpr'] !== '1') {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }
        if (running) throw i18n.fail('errBusy');
        running = true;
        try {
          const body = JSON.parse((await readBody(req)) || '{}');
          const reset = Boolean(body.reset);
          const query = reset ? '' : String(body.q || '').trim().split(/[\s,]+/)[0];
          if (!reset && !query) throw i18n.fail('errTypeQuery');
          const { rows, base, cfg } = await run.prepare(query, opts);
          const changed = rows.some((r) => r.changed);
          const picked = Array.isArray(body.apps) ? body.apps.map(String) : [];
          const started = !reset && changed ? await run.startApps(rows, cfg, picked) : [];
          console.log(u.color.gray(`  run: ${reset ? 'back to ' + base : query}`));
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ query, reset, base, changed, rows, started }));
        } finally {
          running = false;
        }
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/branches') {
        const data = await loadBranches(opts, url.searchParams.get('refresh') === '1');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(data));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/check') {
        const { sections, queries } = await searchBranches(url.searchParams.get('q'), false);
        console.log(u.color.gray(`  searched: ${queries.join(' ')}`));
        const found = sections.filter((s) => s.withBranch > 0).length;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Gpr-Found': String(found) });
        res.end(check.renderSections(sections, { ...opts, runLink: true }, i18n.reqLang(req)));
        return;
      }
      // The last search, to share: as a chat message (format=text) or as a page to download (format=page).
      if (req.method === 'GET' && url.pathname === '/api/check/share') {
        const { sections, queries, at } = await searchBranches(url.searchParams.get('q'), true);
        const lang = i18n.reqLang(req);
        if (url.searchParams.get('format') === 'page') {
          const theme = url.searchParams.get('theme') === 'light' ? 'light' : 'dark';
          const name = `gitflow-pr-${queries.join('_').replace(/[^\w.-]/g, '_').slice(0, 80)}.html`;
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Disposition': `attachment; filename="${name}"`,
          });
          res.end(check.pageHtml(sections, opts, lang, { generatedAt: at, theme }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(check.shareText(sections, opts, lang)));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      if (err && err.msg) res.end(i18n.say(i18n.reqLang(req), err.msg));
      else res.end(err && err.message ? err.message : String(err));
    }
  });

  loadBranches(opts).catch(() => {}); // warm up the suggestions while the browser opens
  const port = await listen(server, opts.port, 10);
  const address = `http://127.0.0.1:${port}`;
  console.log(`${u.color.bold('gitflow-pr')} running at ${address}`);
  console.log(u.color.gray(first.repos.length
    ? `${first.repos.length} repositories ${first.source === 'folder' ? 'in ' + first.base : 'selected on GitHub'}. Press Ctrl+C to stop.`
    : 'No repositories yet: choose them in the Repositories tab. Press Ctrl+C to stop.'));
  if (!opts.noOpen) {
    // A tab left open from an earlier run reconnects by itself within a second or two.
    await new Promise((r) => setTimeout(r, Number(process.env.GITFLOW_PR_RECONNECT_MS) || 2500));
    if (pages.size > 0) console.log(u.color.gray('Refreshed the page that was already open.'));
    else u.openUrl(address);
  }

  await new Promise((resolve) => {
    let stopped = false;
    stop = () => {
      if (stopped) return;
      stopped = true;
      server.close(() => resolve());
      if (server.closeAllConnections) server.closeAllConnections(); // browsers keep connections open
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    if (opts.autoStop) {
      // The open page pings every 20 s. Stop a minute after the last sign of life,
      // or after 3 minutes if the page was never opened.
      const grace = Number(process.env.GITFLOW_PR_AUTOSTOP_MS) || 60000;
      const timer = setInterval(() => {
        if (pages.size > 0) lastSeen = Date.now(); // a connected page counts as in use
        const idle = Date.now() - lastSeen;
        if ((pageOpened && idle > grace) || (!pageOpened && idle > grace * 3)) {
          clearInterval(timer);
          console.log('No page open any more, stopping.');
          stop();
        }
      }, Math.min(5000, Math.max(250, grace / 4)));
      timer.unref();
    }
  });
  return 0;
}

module.exports = { main, HELP };
