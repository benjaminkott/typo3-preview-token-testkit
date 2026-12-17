# Test kit for the TYPO3 preview token chain

Tools to check the preview token chain for TYPO3 core
(Gerrit 97235 and the changes after it, topic `cross-domain-preview`)
in a real browser:

- `extension/preview_token_forms`: a test extension. Its command builds
  the same small website twice, with menus, hidden pages, workspace
  changes, content elements, redirects and Extbase forms. Each page shows
  a debug panel.
- `instance/`: scripts that put the extension into a TYPO3 instance and
  build the website.
- `browser/`: three Playwright probes. They attack the token, compare a
  preview with a token against a preview with the cookie, and follow every
  way to the next page.
- `mutation/`: scripts that remove each guard of the chain in a copy of
  the core and check that a test fails.

The kit tests the chain. It is not part of it and does not go to Gerrit.

## What you need

- A TYPO3 core checkout with the chain, used as instance (classic mode
  with `typo3conf/`), with the system extensions `workspaces`,
  `redirects` and `extbase`.
- Two host names for this instance: the host of the backend and a
  second host that the cookie of the backend session does not reach.
- HTTPS on both hosts. On plain HTTP, browsers send no `Sec-Fetch`
  headers, and a part of the probes does not apply.
- Node.js 20 or newer for the probes. Python 3 and the
  `Build/Scripts/runTests.sh` of the core for the mutation scripts.

## Build the website

```bash
TYPO3_ROOT=/path/to/instance \
BACKEND_HOST=typo3.example.test \
TOKEN_HOST=site-b.typo3.example.test \
TYPO3_CLI="ddev exec php bin/typo3" \
instance/deploy.sh
```

`TYPO3_CLI` is how to run `bin/typo3` in the instance; the default is
`php bin/typo3`. The script copies the extension to
`typo3conf/ext/`, writes the two site configurations `mini-token` and
`mini-cookie`, and runs `bin/typo3 preview:minisite`.

For a worktree made by the DDEV add-on Branchery in the core project:

```bash
instance/deploy-branchery.sh <worktree> /path/to/core/checkout
```

The DDEV project needs `site-b.<project>` in `additional_hostnames`.
Branchery then gives the worktree the address
`<worktree>-site-b.<project>.ddev.site`.

Run the script again at any time. The command removes its own records
first and creates everything with fixed uids, so each run gives the same
result. It ends with a checksum of all its records:
two runs that print the same checksum built the same website.

### What the command creates

| | |
|---|---|
| Page trees | 9200 on `TOKEN_HOST` (a preview needs a token), 9300 on `BACKEND_HOST` (the cookie is enough). Both have the same pages under `/mini/`. |
| Users | `mini-admin` (administrator) and `mini-editor` (editor with the group "Mini site editors"), both with the password `Mini-Test-2026!` |
| Workspace | "Mini site" (9200) with changes on pages and content elements |
| Frontend group | "Mini site visitors" (9200), for pages and elements with access restrictions |
| Redirects | `/mini/redirect-to-hidden` (absolute address of a hidden page) and `/mini/redirect-to-visible` (`t3://page`) on each host |
| Files | `preview-mini-site.png` and `preview-guard.txt` in the default storage |

The password is for a local test instance only. Do not build the
website in an instance that others can reach.

The pages, below `/mini/`:

- **Pages**: visible, hidden, hidden with subpages, scheduled, expired,
  not in the menu, for a frontend group, shortcut to a hidden page,
  hidden at login.
- **Workspace**: unchanged, renamed, hidden, shown, deleted and moved in
  the workspace, and a page that is new in it.
- **Content**: hidden, scheduled, expired and restricted elements, a
  cropped image, and changes to elements in the workspace, also on a
  hidden page.
- **Interaction**: links, a shortcut, redirects, script navigations, back
  and reload (page 52), GET and POST forms with Extbase (page 54), a page
  that tries 15 ways to write (page 56), and a hidden page that
  `mini-editor` may not see (page 57).
- **Languages**: a translated page, a hidden translation and a hidden
  page with a translation.

Each page shows a debug panel: how the request was authenticated
(token, cookie or nobody), the backend user and workspace, the frontend
groups, the simulated date, the cache and the request headers. The same
data is in `script#debug` as JSON, which the probes read.

### Put a user into the workspace

```bash
TYPO3_ROOT=... TYPO3_CLI=... instance/workspace.sh mini-editor 9200
TYPO3_ROOT=... TYPO3_CLI=... instance/workspace.sh mini-editor 0
```

Building the website again puts both users back into the live
workspace.

## Run the probes

```bash
cd browser
npm install
npx playwright install chromium
export BACKEND_URL=https://typo3.example.test
export TOKEN_SITE_URL=https://site-b.typo3.example.test
node run.mjs guards
node run.mjs interaction
node run.mjs compare
```

| Variable | Meaning |
|---|---|
| `BACKEND_URL` | Address of the backend host, without a path |
| `TOKEN_SITE_URL` | Address of the second host, without a path |
| `MINI_USER` | User for `interaction` and `compare`, default `mini-admin` |
| `MINI_PASSWORD` | Default `Mini-Test-2026!` |
| `ONLY` | `guards` only: names of sections, separated by commas |
| `PART` | `compare` only: start and end of the page list, for example `0,10` |
| `HEADED` | Any value shows the browser |

Each probe prints one line per check and exits with 1 if a check failed
or the two previews differ.

- **guards** (about 2 minutes): 86 checks in sections. The token itself
  (used twice, 12 requests at the same time, wrong values), its address,
  the frame, the response headers, the rights of the editor, addresses
  and origins that a page sends to the backend, messages between the
  windows, a foreign website that frames the preview, the "View" link,
  15 attempts to write with a token (and with the cookie as a control),
  and the end of the session (it waits until a token has expired).
- **interaction**: 14 ways to the next page and 4 forms in the frame of
  the Preview module. The workspace is the one the user is in.
- **compare**: opens 30 pages with a token and with the cookie and
  compares what the debug panel and the page show. Some values have to
  differ, for example that a token can only read and that its page is
  not cached. The probe leaves them out.

Each section of `guards` has a time limit, and all windows are closed at
the end, so a run cannot hang. Chrome asks before a public website may
frame a local address. The probe grants this permission, so the attack
really reaches the site; a control check makes sure of that.

Run the probes one at a time and not while `runTests.sh` starts or stops
containers. A change of the container network breaks running requests.

To check a workspace, put the user into it first, for example:

```bash
TYPO3_ROOT=... TYPO3_CLI=... instance/workspace.sh mini-editor 9200
MINI_USER=mini-editor node run.mjs interaction
MINI_USER=mini-editor node run.mjs compare
```

### Known differences that are no errors

- The workspace preview shows the live page next to the version in the
  workspace. The live frame gets no token, so a hidden page shows
  "Page not found" there on the second host. With the cookie it shows.
- A redirect with `t3://page` to a hidden page ends in "Page not found",
  with a token and with the cookie. That is why the mini site uses an
  absolute address for the hidden page.

### A redirect takes 10 seconds

If `interaction` fails on `#redirect-record` and `#redirect-visible`
and the frame stays on the page, check the webhooks of the instance. A
webhook for `typo3/redirect-was-hit` is sent during the request. If its
address cannot be reached, each redirect waits for the timeout.
`preview:minisite` prints a warning when such a webhook is active.

## Check that the tests cover the guards

`mutation/mutate-php.py` knows 86 places in PHP where the chain protects
the preview, `mutation/mutate-js.py` 12 places in TypeScript. For each
one, the script changes the code so that the guard no longer works, runs
the tests that belong to it, and restores the file. A guard is covered
if a test fails.

```bash
# copies of a core checkout with the chain and with vendor/ (and Build/node_modules for TypeScript)
rsync -a --exclude .git /path/to/core/ /tmp/copy1/
rsync -a --exclude .git /path/to/core/ /tmp/copy2/
export RUNTESTS_ARGS="-b docker"         # optional, options for runTests.sh
python3 mutation/mutate-php.py /tmp/copy1 /tmp/copy2
python3 mutation/mutate-js.py /tmp/copy1
python3 mutation/mutate-php.py /tmp/copy1 -kredirect   # only mutations with "redirect" in the name
```

Each copy runs one mutation at a time, so more copies run in parallel.
The scripts never change the checkout itself. Each line says `CAUGHT`
(a test failed, the first failing test is named), `SURVIVED` (no test
failed: a gap), `CRASH` or `NOT APPLIED`. `NOT APPLIED` means that the
code changed and the mutation needs an update.

The JavaScript tests load the compiled files, so `mutate-js.py` builds
before each test run. One mutation takes a few minutes.

## Results with the chain of 17 December 2026

- guards: 86 of 86 checks passed.
- interaction: 18 of 18 passed, live as `mini-admin` and in the workspace
  as `mini-editor`.
- compare: 30 of 30 pages equal, in the same two cases.
- Mutations: 86 of 86 in PHP and 12 of 12 in TypeScript caught.
