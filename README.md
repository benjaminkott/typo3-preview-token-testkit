# Test kit for the TYPO3 preview token chain

Tools to check the preview token chain for TYPO3 core
(Gerrit 97235 and the changes after it, topic `cross-domain-preview`)
in a real browser:

- `Makefile`: connects the kit with a core checkout and runs the test
  suite there; `make` lists the targets.
- `extension/preview_token_forms`: a test extension. Its command builds
  the same small website twice, with menus, hidden pages, workspace
  changes, content elements, redirects and Extbase forms. Each page shows
  a debug panel.
- `lib/`: the scripts behind the targets (`setup.sh`, `run.sh`,
  `versions.sh`, `common.sh`), the template of the site configuration,
  the comparison page and the script that writes `build/composer.json`.
- `browser/`: Playwright tests in three files. They attack the token,
  compare a preview with a token against a preview with the cookie, and
  follow every way to the next page.
- `mutation/`: scripts that remove each guard of the chain in a copy of
  the core and check that a test fails.

The kit tests the chain. It is not part of it and does not go to Gerrit.

## Quick start

```bash
git clone https://github.com/TYPO3/typo3.git ../typo3-core
git -C ../typo3-core fetch https://review.typo3.org/Packages/TYPO3.CMS refs/changes/19/98719/8
git -C ../typo3-core checkout --detach FETCH_HEAD
make setup CORE=../typo3-core
make test
```

That is all a user does: check out TYPO3 core, link it, run the suite.
The two `git` lines get the state of `core.lock`; any other checkout
works too, see below.

The checkout only provides the code. **The kit writes nothing there.**
The test instance lives in `build/` of this folder: a Composer
installation whose system extensions are path repositories on
`core/typo3/sysext/*`, so they are the files of the checkout. The other
packages get the versions of the `composer.lock` of the checkout. The
test extension comes from `extension/` the same way. This folder is the
DDEV project `typo3-preview-token-testkit`, which mounts the checkout
read-only at the same path as on the host, so the link `core/` also
works in the container.

Node.js, Playwright and Chromium also run in the web container of DDEV,
in the Node.js version of `.ddev/config.yaml` (26). A Node.js installed
on the host is not used, except by the mutation scripts (see below).
For this, `make setup` also mounts this folder at its host path in the
container, so paths stay the same there.

`make setup CORE=<core checkout>`:

1. links the checkout as `core/`,
2. compares it with `core.lock` and prints the commands to get that
   state,
3. writes `build/composer.json`, the PHP version of the core, the
   mounts, the X11 socket of the host for headed tests, and
   `.ddev/web-build/Dockerfile.playwright`, which puts
   Chromium of the Playwright version in `browser/package.json` with
   its system packages into the image of the web container,
4. starts DDEV and runs `composer update`; all output stays visible,
   because the first start downloads the images, Chromium and the
   packages for minutes,
5. the first time, runs `bin/typo3 setup` and allows the two hosts
   `typo3-preview-token-testkit.ddev.site` and
   `site-b.typo3-preview-token-testkit.ddev.site`,
6. builds the mini site and runs `npm install` in `browser/`.

Run `make setup` again after the Playwright version in
`browser/package.json` changed, so the image gets the matching Chromium.

Then log in at `https://typo3-preview-token-testkit.ddev.site/typo3/` as
`admin` (administrator), `editor` or `workspace-editor`, all with the
password `#Password1`. `bin/typo3 setup` needs an administrator of its
own; the script removes it again, because the mini site brings its
users.

Run it again after the checkout changed, or to link another one. `core`,
`build/` and `results/` are local and ignored by git.

The targets of the `Makefile`:

| Target | What it does |
|---|---|
| `make setup CORE=<checkout>` | links the checkout and builds the test instance |
| `make test` | builds the mini site, then runs all Playwright tests; `CORE=<checkout>` links that checkout first |
| `make playwright` | runs the tests without building the mini site |
| `make deploy` | only builds the mini site |
| `make versions CORES="<checkout> …"` | one comparison of the checkouts; runs the tests only where `results/` has no fitting run (`RERUN=` forces it) |
| `make compare RUNS="…"` | puts runs side by side, default the last two |
| `make report RUNS="…"` | one HTML report of several runs |
| `make show` | prints the address of `results/` in the browser |
| `make mutation N=…` | checks that the tests cover each guard |
| `make clean KEEP="…"` | removes the runs, comparisons and reports in `results/` except the folders in `KEEP` |

`make test` and `make playwright` take `GREP=<text>` (only tests whose
title matches), `PROJECT=guards|admin-live|editor-workspace`,
`ARGS=<more options of playwright test>`, `WORKERS=<n>`, `HEADED=1`
and `SLOWMO=<ms>`. A run
prints one line, writes logs and HTML reports to `results/<time>/` and
fails if a test failed. Before the tests, the mini site build waits
until the instance answers as expected: the login form, a visible page,
404 for the hidden page. Once, right after a core was linked, a request
found `build/vendor/typo3/cms-core` missing and got a PHP error page
with status 200; the cause is not known.

To remove the test instance: `ddev delete --omit-snapshot --yes` in this
folder, then `rm -rf build`.

## Which core

`core.lock` names the state of TYPO3 core that the kit was tested with:
the base commit on `main` and the four changes of the chain with patch
set and commit. `make setup` compares the checkout with it and warns if
it differs.

The mutation scripts look for exact lines of this code. After a new
patch set, update `core.lock` and the mutations that report
`NOT APPLIED`.

## What you need

- Git and DDEV. Node.js, Playwright and Chromium come with the web
  container of DDEV.
- For headed tests, an X server on the host (`DISPLAY` set, socket in
  `/tmp/.X11-unix`); under WSL, WSLg of Windows 11 provides it.
- rsync, Docker or Podman, and Node.js 22 or newer on the host for the
  mutation scripts: they run `Build/Scripts/runTests.sh` of the core in
  copies of the checkout, which starts containers of its own.

## Build the website

`make test` and `make deploy` build it: they write the
two site configurations `mini-token` and `mini-cookie` to
`build/config/sites/` and runs `bin/typo3 preview:minisite`.

Run it again at any time. The command removes its own records first and
creates everything with fixed uids, so each run gives the same result.
It ends with a checksum of the mini site: its pages, elements, file
references and redirects with the fields it sets, and the versions in the
workspace. What belongs to the instance is left out: fields of other
extensions, times, host names, the position of the root pages and the
uids that the database gives to versions. Two instances that print the
same checksum have the same mini site. To see what differs, write the
data of both and compare them:

```bash
. lib/common.sh                                        # defines typo3 and deploy
deploy --checksum-data=var/checksum.json               # writes build/var/checksum.json
```

With the chain of `core.lock`, the checksum is `81e2e7e4bd9255de`
(272 records).

### What the command creates

| | |
|---|---|
| Page trees | 9200 on `TOKEN_HOST` (a preview needs a token), 9300 on `BACKEND_HOST` (the cookie is enough). Both have the same pages under `/mini/`. |
| Users | `admin` (administrator), `editor` and `workspace-editor` (editors with the group "Mini site editors"), all with the password `#Password1`. The backend stores the workspace with the user, so the tests in the workspace have an editor of their own and run at the same time as the tests in live. |
| Workspace | "Mini site" (9200) with changes on pages and content elements |
| Frontend group | "Mini site visitors" (9200), for pages and elements with access restrictions |
| Frontend users | `member` with the password `#Password1` and the group "Mini site visitors", in the storage folder of each page tree, for the login with felogin |
| Redirects | `/mini/redirect-to-hidden` (absolute address of a hidden page) and `/mini/redirect-to-visible` (`t3://page`) on each host |
| Files | `preview-mini-site.png` and `preview-guard.txt` in the default storage |

The password is for a local test instance only. Do not build the
website in an instance that others can reach. If other users with the
names `admin`, `editor` or `workspace-editor` exist, the command stops
and names them.

The pages, below `/mini/`:

- **Pages**: visible, hidden, hidden with subpages, scheduled, expired,
  not in the menu, for a frontend group, shortcut to a hidden page,
  hidden at login, and a hidden page only for the "View" button of the
  edit form (page 21): that button saves the page before it opens the
  preview, so no other test may compare it.
- **Workspace**: unchanged, renamed, hidden, shown, deleted and moved in
  the workspace, and a page that is new in it.
- **Content**: hidden, scheduled, expired and restricted elements, a
  cropped image, and changes to elements in the workspace, also on a
  hidden page.
- **Interaction**: links, a shortcut, redirects, script navigations, back
  and reload, a link to another website (page 52), GET and POST forms
  with Extbase, a POST form into a new tab and one to the other host,
  and a form of the form framework with two steps and a summary (page
  54), a page that tries 15 ways to write (page 56), and a hidden page
  that `editor` may not see (page 57).
- **Extensions**: a hidden page with the login of felogin (page 71), a
  visible page whose words go into the search index (page 72) and a
  hidden page with indexed_search (page 73). The mini site enables
  `config.index_enable` and removes the index entries of its pages when
  it is built again.
- **Languages**: a translated page, a hidden translation and a hidden
  page with a translation.

Each page shows a debug panel: how the request was authenticated
(token, cookie or nobody), the backend user and workspace, the frontend
groups, the simulated date, the cache and the request headers. The same
data is in `script#debug` as JSON, which the tests read.

### Put a user into the workspace

```bash
. lib/common.sh
typo3 preview:minisite:workspace editor 9200
typo3 preview:minisite:workspace editor 0
```

Building the website again puts all users back into the live
workspace. The tests do not need this: each Playwright project puts its
users into its workspace itself.

## Run the tests

The tests use the Playwright test runner (`@playwright/test`):

- `browser/tests/guards.spec.js`, 147 tests: the token itself (used
  twice, 12 requests at the same time, wrong values), its address, the
  frame, the response headers, the rights of the editor, addresses and
  origins that a page sends to the backend, messages between the
  windows, a foreign website that frames the preview, the "View" link,
  and the end of the session.
  - The tests of the token itself, its address, the frame, the answer
    and the end of the session get their token from the link of the
    "View" button of the preview module (`/typo3/preview`): the editor
    opens the link and takes the address of its frame, unused. 97235
    brings this page, so these tests show what 97235 does on its own.
    Only the tests that send changed fields (rights, addresses,
    origins, CSRF) use the AJAX route `preview_token` of 98325.
  - Read-only: 15 attempts to write (DataHandler, user settings, rights,
    files), each a test of its own, for `editor` and `admin`: with a
    token each one has to be blocked, with the cookie (control) each
    one has to write. The result of each attempt ("WRITTEN", "no
    effect" or "denied #code message") is a note of the test, in the
    report and on the comparison page. The guards page itself shows the
    attempts as a table with ✓ and ✗.
  - End of the session: two tokens are issued at the same time; the
    first one still shows the page after 50 seconds, the second one is
    refused after 62 (a token can be used once). The preview module
    stays open for 62 seconds; then a reload and a link still show the
    pages, each with a new token. A token is invalid after the logout.
    These tests wait, so they run at the same time.
- `browser/tests/interaction.spec.js`, 27 tests in the frame of the
  Preview module: 16 ways to the next page, among them a link to another
  website (the backend answers with no address, and its CSP does not
  let the frame load the website), 8 forms (Extbase, a new tab, another
  host, the form framework), the login and logout with felogin, also
  after a reload, and indexed_search: the visible page is found, the
  hidden page that was just previewed is not in the index.
- `browser/tests/backend-buttons.spec.js`, 9 tests: the "View" buttons
  of the backend open a hidden page with a token: page module, list
  module (page, content element, context menu), page tree context menu,
  edit form. Live, the window is `/typo3/preview`, and a visible page
  opens directly without a token. In the workspace each button opens
  `/typo3/workspace/preview-control` with a frame with token and a live
  frame without one; the workspace preview gets only the page id, so an
  element has no `#c<uid>` anchor there.
- `browser/tests/uniform.spec.js`, 30 tests: one rule for every way.
  Five pages (hidden, start time in the future, frontend group only,
  visible, hidden on the host of the backend) are opened through the
  preview module, its "View" button, the page module, the list module
  and the context menu of the page tree. Each way has to show each page
  by the same means: with a token in a frame, live directly as for a
  visitor, or with the cookie on the host of the backend. A last test
  per page compares what the five ways showed. The note of each test
  is the address of the window and what the frame showed.
- `browser/tests/compare.spec.js`, 30 tests: each page with a token and
  with the cookie; what the debug panel and the page show has to be the
  same. Values that differ by design are left out, for example how the
  request was authenticated; that a token can only read and that its
  page is not cached is checked on its own.
- `browser/support/`: login fixtures, the token request, helpers for the
  Preview module and the windows of the "View" buttons, the label of a
  run and the reporter for `compare`.

Each test says what it checks, and each describe block what its tests
are about (`checks()` and `about()` from `support/fixtures.js`). The
HTML report shows them as annotations, the comparison page under each
test and group. The workers log in one after the other: two logins of
the same user at the same moment both insert the registry entry
`core-formProtectionSessionToken:<uid>`, and the second one fails with
a duplicate key.

`browser/playwright.config.js` runs them in three projects, 339 tests
in all:

| Project | Users and workspace | Tests |
|---|---|---|
| `guards` | editor, and admin for "Read-only", live | `guards.spec.js` |
| `admin-live` | admin, live | `backend-buttons.spec.js`, `uniform.spec.js`, `interaction.spec.js`, `compare.spec.js` |
| `editor-workspace` | workspace-editor, workspace 9200 | `backend-buttons.spec.js`, `uniform.spec.js`, `interaction.spec.js`, `compare.spec.js` |

Each project logs its users in and switches them into its workspace
through the workspace selector of the backend (AJAX route
`workspace_switch`), so the projects run in any order and alone. The
choice is stored with the user: after a run, workspace-editor is in
workspace 9200. The project names start with the label of the run, for example
`chain cac57fd · guards`.

`make playwright` runs all projects in one `playwright test`:

```bash
make playwright GREP="The token itself"
make playwright PROJECT=editor-workspace
make playwright GREP="#redirect" HEADED=1 SLOWMO=500
```

`HEADED=1` shows the browser while the tests run, one test at a time
(unless `WORKERS` says otherwise), and prints the test list to the
terminal as well as to `tests.log`. `SLOWMO=<ms>` waits before each
browser action, so one can follow it. Under WSL the browser windows need
WSLg (Windows 11).

### Run tests by hand

`make playwright` writes each run to `results/`. To try a single test,
to watch one or to debug one, run Playwright yourself with
`ddev playwright` (`.ddev/commands/host/playwright`). It runs
`npx playwright` in `browser/` of the web container, with
`BACKEND_URL` and `TOKEN_SITE_URL` already set, and takes all arguments
of `npx playwright`:

```bash
ddev playwright test                                         # all tests, three workers
ddev playwright test tests/guards.spec.js                    # one file
ddev playwright test --grep "The token itself"               # tests whose title matches
ddev playwright test --project "*editor-workspace"           # one project
ddev playwright test --grep "#redirect" --headed --workers 1 # watch it in a browser window
SLOWMO=500 ddev playwright test --headed --workers 1         # slower, to follow each step
ddev playwright test --debug --grep "Answer"                 # step through with the Playwright inspector
ddev playwright test --last-failed                           # only the tests that failed last time
# the report: https://results.typo3-preview-token-testkit.ddev.site/manual/
```

Notes:

- The project names start with the label of the run, so
  `--project` needs the `*` in front, for example `*guards`.
- `--headed` and `--debug` open their windows through the X11 socket of
  the host (see "What you need"). Without it, Chromium cannot start
  headed; the headless tests run anyway.
- `ddev playwright` passes the variables of the table below from the
  host shell into the container, for example `SLOWMO` and `WORKERS`;
  others stay on the host.
- A run by hand writes its HTML report to `results/manual/`, each run
  over the last one, and its traces to `browser/test-results/`. It has
  no `tests.json`, so `make compare` does not see it.
- The Playwright extension of VS Code starts `npx playwright` on the
  host and so needs Node.js there; with this kit, use `ddev playwright`.

| Variable | Meaning |
|---|---|
| `BACKEND_URL` | Address of the backend host, without a path |
| `TOKEN_SITE_URL` | Address of the second host, without a path |
| `MINI_PASSWORD` | Default `#Password1` |
| `RUN_LABEL` | Name of the run instead of the one from `core.lock` |
| `REPORT_DIR` | Folder for the reports; `make` sets `results/<time>` |
| `npm_config_loglevel` | Set to `error`, so `npx` prints no notices |
| `WORKERS` | Number of tests at the same time, default 3 |
| `SLOWMO` | Pause in ms before each browser action, default 0 |

Three workers run the files and projects at the same time (`WORKERS`
changes the number, `WORKERS=1` runs one test at a time). The tests of a
file run one after the other. A failed test keeps a Playwright trace; the
interaction tests also attach the last requests of the page.

Chrome asks before a public website may frame a local address. The tests
grant this permission, so the attack really reaches the site; a control
test makes sure of that.

Do not run the tests while `runTests.sh` starts or stops containers. A
change of the container network breaks running requests.

## Look at the results

DDEV serves `results/` on a third host, as long as the project runs:
**https://results.typo3-preview-token-testkit.ddev.site/** (`make show`
prints it). Nothing has to be started or generated.

The start page compares the scenarios. A scenario is a state of the
core: the chain, a part of it, another core, the base. The page reads
the runs in `results/` when it opens and builds the comparison in the
browser (`lib/compare/`):

- one card per scenario, named after `core.lock` (Chain, First change
  …, Chain up to …, Base), with its one run of all tests. A new run of
  all tests replaces the old one: the page shows it live while it runs,
  and the old run is removed when it has finished. Runs with `GREP`,
  `PROJECT` or `ARGS` belong to no scenario and are not shown. A
  checkbox hides a scenario (`?hide=<commit>` in the address).
- a running run is shown live: its tests are `queued`, `running` or
  have their result, and the page loads them again every three seconds.
  It looks for new runs every 30 seconds, and draws itself again only
  when something changed, so folded groups stay folded.
- key figures, the backend ways (below), then the tests by case or by
  backend way and describe block, one column per scenario. Filters show
  the differences, the tests that fail somewhere or all, by case, by
  way and by text. A click on a test shows the error messages side by
  side, a click on a result opens the test in the HTML report of its
  run. The page follows the light or dark mode of the system.
- `/?C=N;O=D` lists the folders of `results/`, newest first.

Each run of `make test` or `make playwright` writes
`results/<time>/`: `tests.log`, the HTML report in `report/`, the blob
report in `blob/`, `tests.json` (one entry per test, written while the
tests run), `progress.json` (when it was updated and whether it has
finished), the traces of failed tests in `artifacts/`, and `run.json`
with the label of the run, the core commit, the state of the tests, the
checksum of the mini site (if it was built in this run) and the
arguments. The label comes from `core.lock`: `chain cac57fd`,
`chain up to 98325 …`, `base 271138e` or `core <commit>`; `RUN_LABEL`
sets another one. Runs by hand put their HTML report in
`results/manual/`.

```bash
make compare                                            # summary of the last two runs and a link to the page
make compare RUNS="2026-12-17-162315 2026-12-17-164136 last"
make report                                             # the last run as one Playwright report
make report RUNS="2026-12-17-162315 2026-12-17-164136"
make show                                               # the address of the page
```

- `compare` prints the summary in the terminal: the result of each run,
  the different tests and the counts per backend way, then the address
  of the page with exactly these runs. Page and summary build the
  comparison with the same code, `lib/compare/data.js`.
- `report` merges the blob reports of the runs into one Playwright HTML
  report in `results/report-<time>/`; each test appears once per run,
  marked with the label, and can be filtered by it.

`results/` cleans itself after each command: it keeps one run per
scenario (the newest finished run of all tests of each core commit),
the runs that have not finished, the newest three runs with `GREP`,
`PROJECT` or `ARGS` (`KEEP_RUNS=<n>` for more), the newest merged
report, the newest `make mutation` run, `manual/` and the setup logs.
A failed run can take more
than 1 GB, because its traces are in `artifacts/`, in the blob report
and in the HTML report. `CLEAN=no` keeps everything;
`make clean KEEP="…"` removes all but the named folders at once.

### Backend ways

Each test names the way through the backend by which it reaches a
preview, in `browser/support/ways.js`: the second argument of `about()`
for a describe block, of `checks()` for a test that takes another way.
The comparison page shows one line per way, with the passed tests
of each scenario; a click shows only the tests of that way, and "By backend
way" groups the list by way. `make compare` also prints the counts per
way. The HTML report shows the way as an annotation of each test.

| Way | Entry | Tests |
|---|---|---|
| Preview module | Web › Preview, `/typo3/module/page-preview` | the backend puts the first token into the address of the frame; for each next page the frame asks the backend window for a token with postMessage; links, forms, felogin, indexed_search, read-only attempts and the token-versus-cookie comparison happen inside it |
| "View" button of the preview module | `/typo3/preview?url=…&page=…&hmac=…` | the backend page that shows the page in a frame with a token, and changed links; the source of the tokens for the guards on the token itself |
| Page module: "View webpage" | doc header of Web › Page | new window: live `/typo3/preview`, in a workspace `/typo3/workspace/preview-control` |
| List module: "View webpage" and "View" | doc header and record actions of Web › List | new window like the page module |
| Context menu "Show" | page tree, records in the list module | new window like the page module |
| Edit form: "View" | FormEngine | saves, then a new window like the page module |
| All ways compared | the ways above, for the same page | `uniform.spec.js`: the five ways showed the page by the same means |
| Token route, called directly | AJAX route `preview_token` | no click: tokens for changed fields, which a visitor then requests; what an attacker with a backend session can do |
| Visitor without a backend | the site | requests without a valid token, and the page cache after the previews |

For the counter-test, run the tests once with the chain and once
without it, then `make compare`, or all at once with `make versions`
(see the counter-test below).

### Known differences that are no errors

- The workspace preview shows the live page next to the version in the
  workspace. The live frame gets no token, so a hidden page shows
  "Page not found" there on the second host. With the cookie it shows.
- A redirect with `t3://page` to a hidden page ends in "Page not found",
  with a token and with the cookie. That is why the mini site uses an
  absolute address for the hidden page.

### A redirect takes 10 seconds

If `interaction` fails on `#redirect-record` and `#redirect-visible`
and the frame stays on the page, check the webhooks of the instance,
for example after a database was copied in. A
webhook for `typo3/redirect-was-hit` is sent during the request. If its
address cannot be reached, each redirect waits for the timeout.
`preview:minisite` prints a warning when such a webhook is active.

## Check that the tests cover the guards

`mutation/mutations-php.mjs` lists 92 places in PHP where the chain
protects the preview, `mutation/mutations-js.mjs` 14 places in
TypeScript, each with the code that removes the guard and the tests that
belong to it. `mutation/mutate.mjs` changes the code, runs these tests,
and restores the file. A guard is covered if a test fails.

```bash
make mutation                                          # 2 copies of core/, PHP then TypeScript
make mutation N=4                                      # 4 copies, faster with enough memory
make mutation N=1 MUTATION_FILTER=redirect             # only mutations with "redirect" in the name
make mutation N=1 MUTATION_FILTER="token lives longer,sandbox"   # several texts
```

`mutation/run.sh` does the work. It copies `core/` without `.git` to
`~/.cache/typo3-preview-token-testkit/` (or `MUTATION_DIR`), runs
`composer install` and `npm ci` there, so nothing is written into the
checkout, and removes the copies at the end unless `KEEP_COPIES` is set.
Each copy needs a few GB. `RUNTESTS_ARGS` passes options to
`runTests.sh`, for example `RUNTESTS_ARGS="-b docker"`. `mutate.mjs`
runs with the Node.js of the host, not in DDEV: it starts `runTests.sh`,
which needs Docker. It also runs alone, on copies made by hand:

```bash
node mutation/mutate.mjs php /tmp/copy1 /tmp/copy2
node mutation/mutate.mjs js /tmp/copy1
node mutation/mutate.mjs php /tmp/copy1 --only=redirect   # only mutations with "redirect" in the name
```

Each copy runs one mutation at a time, so more copies run in parallel.
The scripts never change the checkout itself. Each line says `CAUGHT`
(a test failed, the first failing test is named), `SURVIVED` (no test
failed: a gap), `CRASH`, `NO BUILD` or `NOT APPLIED`. `NOT APPLIED` means
that the code changed and the mutation needs an update.

The JavaScript tests load the compiled files, so each TypeScript
mutation is built before its test run. One mutation takes a few minutes.

## Counter-test: a core without the chain

The tests must fail on a core without the chain, otherwise they prove
nothing. Link a checkout at `BASE` of `core.lock`, the commit on `main`
the chain is based on:

```bash
git clone https://github.com/TYPO3/typo3.git ../typo3-core-base
git -C ../typo3-core-base checkout <BASE from core.lock>
make versions CORES="../typo3-core ../typo3-core-base"
```

`make versions` writes one comparison page of all checkouts. For each
checkout it takes the newest run in `results/` with the same core
commit, the same tests and the same options (`GREP`, `PROJECT`, `ARGS`);
only a checkout without such a run is linked, gets the mini site and
runs all tests. The first checkout is linked again at the end. So after
a new patch set only the chain runs again:

```bash
make versions CORES="../typo3-core ../typo3-core-first ../typo3-core-base"
make versions CORES="…" RERUN="../typo3-core-first"   # run this one again anyway
make versions CORES="…" RERUN=all                     # run all again
make test CORE=../typo3-core-first                    # link one checkout and run it alone
```

"The same tests" is a hash over `browser/tests`, `browser/support`,
`browser/playwright.config.js`, `browser/package-lock.json` and
`extension/`, stored as `tests` in `run.json`. After a change there,
every checkout runs again. `results/` keeps one run of all tests per
core commit when it cleans itself, so these runs stay. To see how far
the first change of the chain gets on its own, add a checkout of it:

```bash
git clone ../typo3-core ../typo3-core-first
git -C ../typo3-core-first checkout <commit of 97235 from core.lock>
make versions CORES="../typo3-core ../typo3-core-first ../typo3-core-base"
```

The mini site is built the same way, as it does not use classes of the
chain. Seen on 17 December 2026 with the base of `core.lock`:

- guards, without "End of the session": 47 failed, 37 passed. Each test
  that needs a token fails at "the backend issues a token". The tests
  that pass check that nothing is issued or shown: a token for a foreign
  address, the AJAX route without a login, the hidden page without a
  token. Without the chain nothing is issued at all, so they pass there
  as well; they matter with the chain.
- interaction and compare, a selection: `#link` and `form #post` fail
  with `the module shows "Page Not Found"`, the hidden page 12 differs
  between token and cookie, the visible root page 0 is equal.
- backend buttons and the new interaction tests, live as `admin`: 16
  failed, 2 passed. The two that pass need no token: a visible page,
  which opens directly, and a hidden page on the host of the backend,
  which uses the cookie. The interaction tests fail because the module
  cannot show the hidden page.

The full counter-test takes longer than a run with the chain, because
each failed test restarts the worker and waits for its time limits.

## Results with the chain of 17 December 2026

The chain of `core.lock`: 97235 PS 30, 98766 PS 9, 98325 PS 12 and
98719 PS 11 on `BASE` (`main` of 18 December 2026), with the fixes after
the security review of 17 December 2026. 98325 holds the former changes 98326, 98327,
98329 and 98721, and 97235 the former 98720 and 98767. In PS 28 the
Preview module and the workspace preview ask for a token through the
same `PreviewTokenIssuer::issueIfRequired()`. With this state, one
`make versions` of the chain, of 97235 alone and of `BASE`:

- mini site: checksum `81e2e7e4bd9255de` (272 records), with the users
  `admin`, `editor` and `workspace-editor`.
- The chain: all 341 tests passed (4.8 minutes, three workers,
  Node.js 26 in DDEV).
  - guards: 149 of 149, among them "token used for another page by its
    id in the query" and "opened in a window: the token is used up".
  - uniform: 60 of 60. Each of the five ways shows each of the five
    pages by the same means, live as `admin` and in the workspace as
    `workspace-editor`. Live, a page that needs a token opens in
    `/typo3/preview` for each button, a visible page and a page on the
    host of the backend open directly; in the workspace each button
    opens `/typo3/workspace/preview-control`.
  - backend buttons: 18 of 18, interaction: 54 of 54, compare: 60 of
    60, each in the two cases.
  - By backend way: preview module 197, "View" button of the preview
    module 38, page module 18, list module 14, context menu 14, edit
    form 2, all ways compared 10, token route 36, visitor 12, each all
    passed.
- Only the first change of the chain (97235 PS 30, `0921a8e`): 288
  passed, 53 failed.
  - Passed: uniform 60 of 60, backend buttons 18 of 18, all tests of
    the "View" button (38 of 38), the read-only guards, and the tests
    of the token itself, its address, the frame and the answer, among
    them "used token again": they get their token from `/typo3/preview`
    of 97235. So 97235 treats each way the same on its own.
  - Failed, all needing 98325: 7 guards (the AJAX route for changed
    fields in "Rights of the editor", the token request by postMessage,
    a new token after a reload of the frame), interaction 44 of 54 (the
    next page in the frame), compare 2 of 60.
- Without the chain (`BASE`): 104 passed, 205 failed, 32 skipped
  (19.4 minutes). uniform 18 of 60: only the visible page live and the
  page on the host of the backend, which need no token, agree.
- What stays in the database after the run: page 21, saved live by the
  "View" button of the edit form, and its version in the workspace. The
  copies of the page that the cookie control of the guards makes are
  removed again.
- Mutations: `make mutation` with two copies of the chain before the
  rebase (PS 29/8/11/10; all mutations fit the rebased code, too), `RUNTESTS_ARGS="-b docker"`: 92 of 92 in PHP and 14 of
  14 in TypeScript caught. Each removed guard made at least one test
  fail.
