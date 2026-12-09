# gitflow-pr

**Git flow across many GitHub repositories, with pull requests instead of local merges.**

If your product lives in several repositories (API, web app, admin panel…) and your team uses git flow but merges through pull requests, `gitflow-pr` gives you these commands:

| Command | What it does | Changes anything? |
|---|---|---|
| `gpr check ABC-123` | Finds the branch for an issue in **every** repository and opens a report: pull requests, reviews, and whether it is already in `develop` | No, read-only |
| `gpr ui` | Opens a search page in your browser: type keys or branches and see the same report as `gpr check` | No, read-only |
| `gpr run ABC-123` | Switches your local clones to the issue's branch and starts the apps on your machine, to try it before the merge | Local clones only; nothing is pushed |
| `gpr release 1.4.0` | Does `git flow release start` + `publish` in every repository that changed, and **opens a pull request to `main` instead of running `finish`** | Yes, **only after you type YES** |

Repositories are queried in parallel, so checking ten repos takes about as long as checking one.

---

## Why

`git flow release finish` merges into `main` and `develop` on your machine, tags, and pushes. That breaks as soon as you:

- protect `main` and `develop` so that changes only land through reviewed pull requests, or
- tag only after the deploy, or
- have the same release spread over several repositories.

`gitflow-pr` keeps the git flow branch model (`develop`, `main`, `release/*`, `feature/*`, `hotfix/*`) and replaces the local merge with a pull request on GitHub.

---

## Requirements

Works on **Windows, macOS and Linux**.

- **Node.js** 16 or later (comes with npm and npx)
- **Git**
- **GitHub CLI** (`gh`), logged in: `gh auth login`
- Your repositories cloned side by side in one folder, with `origin` pointing to GitHub:

```
~/code/acme/
├── api/
├── web/
└── admin/
```

---

## Install

```
npm install -g github:rafaelfreire83/gitflow-pr
```

This installs the `gpr` command. Update with the same command. Install a specific version with `github:rafaelfreire83/gitflow-pr#v1.0.0`.
Uninstall with `npm uninstall -g gitflow-pr`.

### Or run it without installing

```
npx github:rafaelfreire83/gpr check ABC-123
npx github:rafaelfreire83/gpr release 1.4.0
```

---

## Quick start

```
cd ~/code/acme
gpr check ABC-123
gpr release 1.4.0
```

To run it from anywhere, tell it where your clones are:

```
# macOS / Linux
export GITFLOW_PR_PATH=~/code/acme

# Windows (cmd or PowerShell), saved for your user; open a new terminal afterwards
setx GITFLOW_PR_PATH C:\code\acme
```

If the current folder is itself a repository, only that repository is used.

---

## `gpr check`

```
gpr check ABC-123
gpr check feature/ABC-123-login-page
gpr check ABC-123 ABC-124 feat/push-notification
gpr check
```

- **With an issue key** (`ABC-123`): looks for `feature/ABC-123-*`, `bugfix/ABC-123-*`, `fix/ABC-123-*` and `hotfix/ABC-123-*` in every repository.
- **With a branch name**: looks for that exact branch. Use it for branches that do not follow the prefixes.
- **With several**: one table for each, in the order given. Handy to check every issue of a release at once.
- **With nothing**: keeps asking for keys until you press Enter on an empty line.

It prints a table in the terminal, one row per repository, followed by the links to each pull request (or to open one). In terminals that support hyperlinks (Windows Terminal, Cmder/ConEmu, iTerm2, VS Code, GNOME Terminal…) the PR number in the table is clickable too (Ctrl+click or Cmd+click):

| Column | Meaning |
|---|---|
| Branch | Branch found. A warning appears at the top if the name differs between repositories |
| Last commit | Hash, date, author and message |
| Pull request | Number, target branch, and state: open, merged, closed or draft |
| Reviews | Approvals and who requested changes. Green when GitHub considers the PR approved |
| In develop? | "in develop", or how many commits are still missing from it |
| Local | Branch checked out in your local clone |

```
ABC-123: feature/ABC-123-login  2 of 3 repositories have the branch · compared with develop · 1.2 s

REPOSITORY  LAST COMMIT               PULL REQUEST        REVIEWS                           IN DEVELOP?                 LOCAL
api         8dc371c 2026-11-29 15:30  #12 → develop open  #12: 2 approvals                  in develop                  develop
web         85abe03 2026-11-25 20:19  #7 → develop open   #7: 0 approvals, more required    18 not in develop, 2 behind  develop
admin       no branch                                                                                                    main

Links:
  api  PR #12  https://github.com/acme/api/pull/12
  web  PR #7   https://github.com/acme/web/pull/7
```

The BRANCH column appears only when the name differs between repositories. Add `--web` to also open the same report as a page in your browser.

---

## `gpr ui`

```
gpr ui
```

Opens a search page in your browser. Type one or more issue keys or branch names, press Enter, and you get the same tables as `gpr check`, with clickable pull requests. Searches that found a branch stay as shortcuts under the search box; remove one with its ×, or all of them with *clear*.

When you search for more than one key or branch, each result comes as a collapsible block whose header already shows the essentials (repositories with the branch, open PRs, PRs without approval, commits not in `develop`, different branch names). Use *expand all* / *collapse all* above the blocks. Repositories without the branch are listed in a single line.

As you type, it suggests issue keys and branch names taken from the branches of your repositories, with how many repositories have each one. Use ↑/↓ and Enter or Tab to pick, Esc to close. The list is cached for a minute; use the *refresh* link under the box to reload it.

- The page is served only on your computer (`http://127.0.0.1:4517`, or the next free port) and uses your own `gh` login. Nothing is sent anywhere else.
- Leave the terminal open while you use it; press Ctrl+C there, or use the *stop* link on the page, to stop it. Running it again while it is already running refreshes the tab that is already open instead of opening a new one (its title blinks so you can spot it; browsers do not let a page bring its own tab to the front). A tab left open after the server stopped comes back by itself when you start it again.
- `--auto-stop` makes it stop by itself about a minute after the page is closed.
- Options: `--port`, `--no-open`, `--auto-stop`, plus the same `--path`, `--develop`, `--prefixes`, `--jira-url` and `--parallel` as `gpr check`.

### Release tab

The *Release* tab does what `gpr release` does, in the page:

1. Type the version (for example `1.4.0`) and click **Show plan**. Nothing is changed yet. You see, for each repository, what will happen (*create branch + PR*, *open PR*, *already done*, *no changes* or *blocked*), why, the issue keys found in the commits, and any warning (for example `main` not merged back into `develop`, or another pull request to `main` still open).
2. Not every repository has to go in. Each repository with changes has an *Include* box, ticked by default; untick the ones that stay out of this release. The issue keys and the confirmation follow what is ticked.
3. If something will be created, type the version again in the confirmation box. **Create release** only turns on when it matches.
4. The page lists the pull requests it opened, with links, and any repository that failed.

A release only takes what `develop` changed and `main` does not have yet: the comparison looks at the files, not only at the commits. A repository whose `develop` is ahead only by commits that change no file (typically the merge that brought `main` back into `develop`) shows as *no changes* and gets no release branch.

The plan is checked again right before creating, so a stale page cannot create something that changed in the meantime. Patch versions (`X.Y.Z` with `Z > 0`) are refused unless you tick *allow a patch version*, as with `--allow-patch`.

### Dark mode

The page opens in dark mode. Use the *light mode* / *dark mode* link at the top to switch; the browser remembers your choice. The `gpr check --web` report is dark too (set `GITFLOW_PR_THEME=light` for a light one).

### Language

The page follows your browser's language, and the `gpr check --web` report follows your system's. English and Portuguese are available. To force one, set `GITFLOW_PR_LANG` to `en` or `pt`. The terminal output is always in English.

### Links to Jira (optional)

Set `GITFLOW_PR_JIRA_URL` to your Jira address (for example `https://your-company.atlassian.net`) and issue keys become links: next to each result title in the page and in `gpr check --web`, in the Release tab, and in the release summary in the terminal. The address stays on your computer; nothing is sent to Jira.

---

### Open it like a desktop app

The page can be installed as an app: in Edge, Chrome or Brave use *Install app* (address bar or browser menu). To have `gpr ui` and the `gpr shortcut` icon always open it in a window of its own, with no address bar, add to the config file:

```json
"ui": { "app": true, "browser": "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe" }
```

`browser` is any Chromium browser; without it, Edge on Windows and Chrome elsewhere.

A window opened with `--app` shows the browser's icon in the taskbar. For the gitflow-pr icon there, like any installed app: run `gpr shortcut --startup` (Windows), which keeps `gpr ui` running in the background from sign-in, then install the page from the browser (*Install app*) and open it from the taskbar or the Start menu. `gpr shortcut --startup --remove` undoes it.

## `gpr run`

```
gpr run ABC-123
gpr run ABC-123 --all
gpr run ABC-123 --apps web,admin
gpr run --up web
gpr run --stop
gpr run --reset
```

Tries an issue on your computer, in one step:

1. Stops if any local clone has uncommitted changes. Nothing is touched.
2. Fetches every clone. Where the issue's branch exists, switches to it; the other clones go to `main` (fast-forward only, so local commits are never lost).
3. Installs dependencies when the lock file changed since the last install.
4. Starts the apps of the changed repositories in the background, with no terminal window; each one writes a log file. An app that was still running from an earlier issue is restarted.

Nothing is pushed and no pull request is touched. `gpr run --status` shows the apps and whether they are running, `gpr run --log web` shows the end of an app's log, `gpr run --stop` stops them (all, or the names given), `gpr run --reset` puts every clone back on `main`, `--no-start` only switches branches, `--apps web,admin` starts those apps whether their repository changed or not, and `--up web` starts an app on what is checked out now, without switching.

The *Run locally* tab of `gpr ui` does the same. Its list of apps shows the address and whether each one is running, with a *start* or *stop* link on each row and a *log* link that shows the app's output, refreshed every few seconds. The address opens the app in the browser you are using, where a PWA can be installed from the address bar. With `run.openAs: "app"`, each running app also gets an *open as app* link that opens it in a window with no address bar (Edge on Windows by default, or `run.browser`; `apps[].window`, e.g. `"420,860"`, sets its size). *Switch and start* starts the apps of the changed repositories; to start one more, use its *start* link. The issue box suggests keys and branches as you type, like the *Branches* tab, and every search result there has a *Run locally* link that opens this tab and runs it for that issue. The repositories on the issue's branch are highlighted at the top of the result.

### Configuring the apps

The apps live in the `run` section of the config file (`%APPDATA%\gitflow-pr\config.json` on Windows, `~/.config/gitflow-pr/config.json` elsewhere), so nothing about your product goes into gitflow-pr itself:

```json
{
  "run": {
    "base": "main",
    "block": ["api.example.com"],
    "generated": ["src/routeTree.gen.ts"],
    "apps": [
      {
        "name": "Web",
        "repo": "acme/web",
        "dir": "C:/code/acme/web",
        "port": 3001,
        "command": "npm run dev -- --port 3001",
        "env": { "VITE_API_URL": "https://api-dev.example.com" }
      }
    ]
  }
}
```

| Field | Meaning |
|---|---|
| `base` | Branch for the clones that do not have the issue's branch. Default `main` |
| `block` | Addresses an app must never use, such as production. An app whose command or `env` contains one is not started |
| `generated` | Files the apps rewrite when they start. They are put back as committed and never count as uncommitted changes |
| `windows` | `true` to open each app in its own terminal window on Windows instead of in the background |
| `dirs` | Extra clones to switch that are not in the repository list |
| `apps[].name` | Name shown in the terminal and the page |
| `apps[].repo` | `owner/name`: the app starts when this repository has the issue's branch |
| `apps[].dir` | Folder of the clone. Optional when the clone is in `--path` |
| `apps[].port` | Port the app listens on. Used for the status, to stop it, and for the default address |
| `apps[].url` | Address to open. Default `http://localhost:<port>` |
| `apps[].command` | Command that starts the app, run in its folder |
| `apps[].env` | Environment variables for the app, such as the API address |
| `apps[].install` | Install command. Default `npm ci`; `false` to skip |
| `apps[].lockfile` | File whose change triggers the install. Default `package-lock.json` |
| `vars` | Values the apps share, such as the API address or a tenant. `{NAME}` in an app's `command`, `env` or `url` is replaced by `vars.NAME` |
| `presets` | Named sets of `vars`, offered as buttons on the page, e.g. `{ "staging": { "API": "https://api.staging.example.com" } }` |
| `ports` | A fixed set of ports the apps share, e.g. `[3000, 3001]` when the API only accepts those. Each app gets a free one when it starts, through `{PORT}` in its `command`, `env` or `url` (`apps[].port` is then ignored). When every port is taken, the page offers to stop a running app and start the new one in its place |
| `onlyAppRepos` | `true`: only the clones that have an app switch branches. The others, such as servers used through their cloud address, stay as they are; the result shows when they have the issue's branch |

`gpr run --stop` and a restart stop whatever listens on the app's port, so give each app a port no other program uses.

### Changing the server without editing the apps

Put the values that change between tests in `run.vars` and refer to them in the apps:

```json
"vars": { "API": "https://api.dev.example.com", "TENANT": "acme" },
"presets": { "dev": { "API": "https://api.dev.example.com" }, "staging": { "API": "https://api.staging.example.com" } },
"apps": [ { "name": "web", "port": 3000, "command": "npm run dev", "env": { "API_URL": "{API}", "TENANT": "{TENANT}" } } ]
```

The *Server* box on the *Run locally* tab shows each value, which apps use it, and a button per preset. *Save and restart* writes the new values to the config and restarts the running apps that use them. In the terminal: `gpr run --vars` shows them and `gpr run --set API=https://...,TENANT=acme` changes them. A value that contains a `block` entry is refused.

---

## Choosing the repositories (no clone needed)

By default gitflow-pr works with the clones in a folder (`--path` / `GITFLOW_PR_PATH`). You can instead pick the repositories straight from GitHub, with no clone and no folder:

- In `gpr ui`, open the *Repositories* tab: it lists every repository your GitHub login can see, grouped by owner. Tick the ones you want and click *Save selection*. When there is no folder and no list yet, the page opens on this tab.
- Or in the terminal: `gpr repos --set owner/a,owner/b`. `gpr repos --available` lists what you can pick, `gpr repos` shows what is in use, and `gpr repos --clear` goes back to the folder.

The list is saved on your computer (`%APPDATA%\gitflow-pr\config.json` on Windows, `~/.config/gitflow-pr/config.json` elsewhere) and every command uses it. `GITFLOW_PR_REPOS=owner/a,owner/b` overrides it. Everything else works the same; only the *Local* column of `gpr check` needs a clone, and it is still filled in when one of the repositories is cloned in the folder.

---

## `gpr sync`

```
gpr sync
```

Lists, in every repository, the commits that are in `main` but not in `develop`, for example a hotfix that was never merged back. For each repository it shows the commits (newest first, merge commits in gray), the issue keys in them, and whether a pull request back to `develop` is open (from `main` or from a `hotfix/` branch). When there is none, it gives the link to open one. Read-only.

The same check is in the *Main → develop* tab of `gpr ui`.

Options: `--path`, `--develop`, `--main`, `--key-pattern`, `--jira-url`, `--parallel`.

---

## `gpr shortcut`

```
gpr shortcut
```

Creates a **gitflow-pr** icon that opens the `gpr ui` page with a double click. Run it once.

On Windows and Linux the icon runs **without a terminal window**. The server stops by itself about a minute after you close the page, or right away with the *stop* link on the page. Double-clicking again refreshes the tab that is already open instead of opening another one. If something prevents it from starting (for example, `gh` not logged in), a page with the error opens instead. Use `gpr shortcut --terminal` if you prefer to keep a terminal window.

| System | Where the icon goes |
|---|---|
| Windows | Desktop and Start menu (find it with the Windows key) |
| macOS | Desktop (`gitflow-pr.command`, opens in Terminal) |
| Linux | Applications menu, and the Desktop if there is one |

The icon opens `gpr ui` for the folder in `GITFLOW_PR_PATH`. If that variable is not set, run `gpr shortcut` from the folder that holds your clones, or pass `--path`. Remove the icon with `gpr shortcut --remove`.

---

## `gpr release`

```
gpr release 1.4.0
gpr release
```

### What it does

1. **Analyzes** every repository in parallel (read-only) and prints the plan:

   | Action | When |
   |---|---|
   | create branch + PR | `develop` has commits that `main` does not |
   | open PR | `release/X.Y.Z` already exists but has no pull request |
   | already done | the branch and the pull request already exist |
   | no changes | `develop` has nothing new; the repository is left out |
   | blocked | tag `vX.Y.Z` already exists |

2. **Warns** you when:
   - `main` has commits that were never merged back into `develop`;
   - another `release/*` or `hotfix/*` pull request to `main` is still open.
3. **Lists the issue keys** found in the commit messages, so you can check them against your issue tracker.
4. **Asks for confirmation.** Type `YES` and it creates `release/X.Y.Z` from `develop` and opens a pull request titled `Release X.Y.Z` to `main`, directly on GitHub. Your local clones are not touched.

### What it does not do

- **No merge.** The pull request is reviewed and merged on GitHub, under your branch protection rules.
- **No tag.** Tag `vX.Y.Z` after you deploy, the way your team prefers.
- **No hotfix.** A version with patch > 0 (e.g. `1.4.1`) is refused, because in git flow a hotfix starts from `main`. Use `--allow-patch` if your releases do use patch numbers.

### Dry run

Run `gpr release 1.4.0` and answer anything other than `YES`. You see the plan and nothing is created.

### Undo

Until the pull request is merged: close it and delete the `release/X.Y.Z` branch on GitHub.

---

## A full release, end to end

1. Feature branches get reviewed pull requests to `develop`.
2. Pick what goes into the release; merge those pull requests into `develop`.
3. `gpr check ABC-123` for each issue, to confirm every repository is ready.
4. Test `develop` (regression).
5. `gpr release 1.4.0`.
6. Review and merge each `Release 1.4.0` pull request into `main`.
7. Deploy, tag `v1.4.0`, and merge `main` back into `develop`.

---

## Options

Pass them after the command, e.g. `gpr check ABC-123 --path ~/code/acme`. Most can also be set once with an environment variable. Run `gpr check --help` or `gpr release --help` for the full list.

| Option | Environment variable | Default | Used by |
|---|---|---|---|
| `--path` | `GITFLOW_PR_PATH` | current folder | both |
| `--develop` | `GITFLOW_PR_DEVELOP` | `develop` | both |
| `--main` | `GITFLOW_PR_MAIN` | `main` | release |
| `--prefixes` | `GITFLOW_PR_PREFIXES` | `feature,bugfix,fix,hotfix` | check |
| `--tag-prefix` | `GITFLOW_PR_TAG_PREFIX` | `v` | release |
| `--key-pattern` | `GITFLOW_PR_KEY_PATTERN` | Jira-style keys such as `ABC-123` | release |
| — | `GITFLOW_PR_LANG` | browser or system language | ui, check --web: `en` or `pt` |
| `--jira-url` | `GITFLOW_PR_JIRA_URL` | none | all: turns issue keys into links to Jira |
| `--parallel` | — | `8` | both: lower it if GitHub rate-limits you |
| `--only` | — | all with changes | release: only these repositories, e.g. `--only api,web` |
| `--skip` | — | none | release: leave these repositories out |
| `--allow-patch` | — | off | release |
| `--yes` | — | off | release: skip the confirmation (for scripts and CI) |
| `--web` | — | off | check: also open the report in the browser |
| — | `GITFLOW_PR_HYPERLINKS=0` | on | check: turn off clickable PR numbers if your terminal shows odd characters |

Example for a team that uses `master` and `bugfix/` only:

```
gpr release 2.0.0 --main master
gpr check PROJ-42 --prefixes bugfix
```

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Log in to GitHub CLI first` | Run `gh auth login` |
| `No GitHub repositories found` | Run it from the folder that holds your clones, or set `GITFLOW_PR_PATH` |
| `GitHub CLI (gh) not found` | Install it from [cli.github.com](https://cli.github.com) |
| A branch named `feat/...` is not found by key | Add the prefix: `--prefixes feat,fix` or `GITFLOW_PR_PREFIXES=feat,fix`, or pass the full branch name |
| Wrong issue keys in the release list | Adjust `--key-pattern` to your tracker's key format |
| Some repositories fail with HTTP 403 / 429 | Rate limit: use `--parallel 4` |

---

## How it works

- Repositories are found by reading the `origin` remote of each Git folder; nothing is configured per repository.
- Plain Node.js, no dependencies. All GitHub access goes through `gh`, with your own login and permissions.
- `check` uses the GitHub API to list matching branches, compare them with `develop`, and read pull requests and reviews.
- `release` creates the branch with the Git refs API (same as `git flow release start` + `publish`) and opens the pull request with `gh pr create`.

---

## License

[MIT](LICENSE)
