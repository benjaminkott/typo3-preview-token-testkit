# Test kit for the TYPO3 preview token chain

Playwright tests for the preview token chain of TYPO3 core (Gerrit 97235
and the changes after it, topic `cross-domain-preview`), run in a real
browser against a test site on two hosts. The kit tests the chain; it is
not part of it and does not go to Gerrit.

## Quick start

You need Git and DDEV. Node.js, Playwright and Chromium run in the web
container of DDEV.

```bash
git clone https://github.com/TYPO3/typo3.git ../typo3-core
. core.lock && git -C ../typo3-core fetch $GERRIT $TIP_REF && git -C ../typo3-core checkout --detach $TIP
make setup CORE=../typo3-core
make test
```

`core.lock` names the state of the core the kit was last tested with.
Any other checkout works too; `make setup` only warns if it differs.

The kit writes nothing into the checkout. The test instance lives in
`build/` of this folder and uses the system extensions of the checkout
through Composer path repositories. Run `make setup` again after the
checkout changed or to link another one.

Backend: `https://typo3-preview-token-testkit.ddev.site/typo3/`, users
`admin`, `editor`, `workspace-editor`, `mount-editor` (only the page
"Pages" and the pages below it) and `no-workspace-editor`
(no right to any workspace), password `#Password1`. The password is for
a local instance only; do not build the site anywhere others can reach.

To remove everything: `ddev delete --omit-snapshot --yes`, then
`rm -rf build`.

## Commands

| Command | What it does |
|---|---|
| `make setup CORE=<checkout>` | links the checkout as `core/` and builds the test instance |
| `make test` | builds the test site, then runs all tests |
| `make playwright` | runs the tests without building the site again |
| `make deploy` | only builds the test site |
| `make versions CORES="<a> <b> …"` | runs the tests for several checkouts and compares them |
| `make compare` / `make report` | compares runs in the terminal / merges them into one HTML report |
| `make show` | prints the address of the results page |
| `make mutation` | checks that the tests cover each guard |
| `make clean` | removes the runs in `results/`, except the folders in `KEEP="…"` |

`make help` lists all options. The common ones:

```bash
make playwright GREP="The token itself"         # only tests whose title matches
make playwright PROJECT=editor-workspace        # one project
make playwright GREP="#redirect" HEADED=1 SLOWMO=500   # watch it in a browser
```

`HEADED=1` needs an X server on the host; under WSL, WSLg of Windows 11
provides it.

## The test site

`make test` and `make deploy` build the same small site twice, with
fixed uids, so each build gives the same result:

- page tree 9200 on `site-b.typo3-preview-token-testkit.ddev.site`, which
  the backend cookie does not reach, so a preview needs a token;
- page tree 9300 on the host of the backend, previewed with the cookie.

A third website with three pages (page tree 9400) is on
`other.preview-token-kit.test`, which exists only inside the containers.
Only `admin` may see it.

The first two have the same pages below `/mini/`: hidden, scheduled, expired and
restricted pages and content, workspace changes, translations,
redirects, links, Extbase forms, the form framework, felogin
and indexed_search. Each page shows
a debug panel (authentication, user, workspace, groups, date, cache);
the tests read the same data from `script#debug`.

The build ends with a checksum. Two instances with the same checksum
have the same site.

Some tests need other settings for single requests: a Content Security
Policy or a database without the table for the tokens.
They send a cookie for that, see `lib/request-settings.php`, so the
tests that run at the same time keep the normal settings.

## The tests

The kit tests only what the test setup of the core cannot: a user in a
real browser on two hosts. The functional and JavaScript tests of the
core check everything that needs no browser or only one host, such as
used and wrong tokens, the headers of the answer, a locked backend, a
changed user and the attempts to write.

| File | What it checks |
|---|---|
| `browser/tests/guards.spec.js` | attacks in the browser: messages between windows, nested and foreign frames, a changed link of the "View" button, the token route without a login or with a wrong route token; the message in the frame for a page without access and after the logout; a public page without access of the editor, shown as to a visitor; and a preview that stays open longer than a token lives |
| `browser/tests/instance.spec.js` | the preview module while the table for the tokens is missing |
| `browser/tests/other-site.spec.js` | a page of another website of the installation, and a preview that an event listener sends to a foreign host |
| `browser/tests/simulation.spec.js` | the simulated date and frontend user group stay on the next page in the frame, and the page cannot choose them |
| `browser/tests/csp.spec.js` | the next page in the frame on a site with a policy that allows only scripts with a nonce |
| `browser/tests/workspace-actions.spec.js` | the frame of the workspace preview after "Discard" and "Publish" |
| `browser/tests/uniform.spec.js` | five ways into the preview (Preview module, its "View" button, page module, list module, context menu) show five kinds of pages by the same means |
| `browser/tests/backend-buttons.spec.js` | every "View" button opens a hidden page with a token |
| `browser/tests/interaction.spec.js` | the next page in the frame: links, forms, scripts, redirects, back, reload, double clicks, felogin, a form with a session, indexed_search; and the message in the frame when the backend gives no token or the limit is reached |
| `browser/tests/foreign.spec.js` | attacks of a foreign website and of a page on the token site on a logged-in editor: open or frame the preview page, ask for a token with `fetch()` or a message |
| `browser/tests/settings.spec.js` | the hosts and the cookie are those of the variant |
| `browser/tests/cookie-domain.spec.js` | only with a cookie for both hosts: each way shows a hidden page without a token |
| `browser/tests/compare.spec.js` | each page looks the same with a token as with the cookie |

A denial is always a 403 with one of two messages: "This preview is not
available." or "This page is not part of the preview." The tests check
them with `browser/support/denial.js`.

They run in three Playwright projects: `guards` (all users, mostly
live), `admin-live` and `editor-workspace` (workspace 9200). Each test
says what it checks and through which backend way it reaches the
preview; the HTML report and the results page show both.

To run Playwright directly, for example to debug a single test:

```bash
ddev playwright test --grep "Answer" --debug
ddev playwright test --project "*guards"      # project names start with the run label
```

Its report goes to `results/manual/`.

## Results

DDEV serves `results/` at
**https://results.typo3-preview-token-testkit.ddev.site/** while the
project runs. The page compares the runs side by side, one column per
core checkout, with filters for differences and failed tests. Each run
of `make test` writes `results/<time>/` with its log, HTML report and
traces. `results/` cleans itself and keeps one full run per core commit
of `core.lock`; runs of other commits go once they are older than
`core.lock`. The page shows only the commits of `core.lock`, with
`/?all=1` every run of all tests.

## Counter-test

The tests must fail without the chain, otherwise they prove nothing.
Compare the chain with its base (`BASE` in `core.lock`) and, if you
like, with the first change alone:

```bash
make versions CORES="../typo3-core ../typo3-core-first ../typo3-core-base"
```

`make versions` only runs a checkout that has no run with the same
tests yet; `RERUN=all` runs all again.

## Mutation check

`make mutation` removes each guard of the chain once, in copies of the
checkout, and runs the tests that belong to it. A guard is covered if a
test fails. The guards are listed in `mutation/mutations-php.mjs` and
`mutation/mutations-js.mjs`.

It needs rsync, Docker and Node.js 22 or newer on the host, because it
runs `Build/Scripts/runTests.sh` of the core. Each copy takes a few GB.

```bash
make mutation N=4                                 # 4 copies in parallel
make mutation N=1 MUTATION_FILTER=redirect        # only some guards
```

`NOT APPLIED` means the code changed and the mutation needs an update.

## Variants

`make test VARIANT=<name>` builds the test site with other hosts or
settings, runs the tests and builds the default again:

| Variant | What differs | Tests |
|---|---|---|
| `default` | all hosts are below `ddev.site`, the same site for a browser | all |
| `cross-site` | the token site is on `site.preview-token-kit.test`, another registrable domain | all |
| `cross-site-fe-none` | also `FE/cookieSameSite` = `none` | all |
| `cross-site-be-lax`, `cross-site-be-none` | also `BE/cookieSameSite` = `lax` or `none` | all |
| `cookie-name` | another `BE/cookieName` | "View" buttons and attacks |
| `cookie-domain`, `cookie-domain-sys` | `BE/cookieDomain` or `SYS/cookieDomain` covers both hosts, so no preview needs a token | `cookie-domain.spec.js` |

`settings.spec.js` runs in each variant and checks that the browser
treats the frame as `cross-site` or `same-site` and stores the cookie as
configured. The domain of the cross-site variants exists only inside the
containers, not in a browser on the host. The settings are in
`lib/variants/`.

Expected to fail in all four cross-site variants: the login of felogin,
once live and once in the workspace. The core sends the cookie with the
nonce of the request token (`__Secure-typo3nonce_…`) always with
`SameSite=Strict`, so Chrome does not store it in a cross-site frame and
the site refuses the login. `FE/cookieSameSite` = `none` alone does not
help. The preview does not change this; it is the same for each
cross-site frame.

Where `FE/cookieSameSite` is the default `lax`, the form with the session
of the frontend user fails as well, once live and once in the workspace:
the browser does not keep that cookie in a cross-site frame. Both tests
pass with `cross-site-fe-none`.

## Other browsers

The tests run in Chromium. For Firefox or WebKit, install the browsers
once and name one:

```bash
make setup CORE=../typo3-core ENGINES="chromium firefox webkit"
make test ENGINE=firefox
```

All tests run in each browser. Three things are measured in another way,
as Playwright or the browser does not show them everywhere:

- The HTTP status of the preview frame: Firefox and WebKit do not give it
  to a script in the page, so there it comes from the answer of the server.
- The cookies of an attack (`foreign.spec.js`): the server writes their
  names down, see `kit_witness` in `lib/request-settings.php`.
- The permission for a public website to open a local address exists only
  in Chromium.

## Troubleshooting

- A redirect takes 10 seconds: a webhook for `typo3/redirect-was-hit`
  points to an address that cannot be reached. `preview:minisite` warns
  about it.
- Do not run the tests while `runTests.sh` starts or stops containers;
  a change of the container network breaks running requests.
- Run `make setup` again after the Playwright version in
  `browser/package.json` changed.
- Expected, not an error: the live frame of the workspace preview shows
  "Page not found" for a hidden page, because it gets no token.

## Last result

State of `core.lock` (97235 PS 33, 98766 PS 13, 98325 PS 17, 98719 PS 16
on `main` of 19 December 2026). The runs used the patch sets before (98766
PS 12, 98325 PS 16, 98719 PS 15), which have the same source code; only the
commit message of 98766 changed.

The same 607 tests on each state of the chain, in Chromium:

| Checkout | Passed | Failed | Did not run | Passes now, not before |
|---|---|---|---|---|
| base without the chain | 160 | 372 | 75 |  |
| 97235 | 447 | 160 | 0 | 287 |
| and 98766 | 450 | 157 | 0 | 3 |
| and 98325 | 571 | 36 | 0 | 127 |
| and 98719, the whole chain | 607 | 0 | 0 | 36 |

The failures with 98325 are all in `simulation.spec.js` and need 98719.
Six of them pass without 98325: with it alone, a link of the page in the
frame can name a simulated date or group itself. 98719 removes these
parameters.

The whole chain in other ways:

| Run | Result |
|---|---|
| `ENGINE=firefox` | 607 of 607 passed |
| `ENGINE=webkit` | 607 of 607 passed |
| `VARIANT=cross-site` | 603 passed, 4 failed |
| `VARIANT=cross-site-fe-none` | 605 passed, 2 failed |
| `VARIANT=cross-site-be-lax` | 603 passed, 4 failed |
| `VARIANT=cross-site-be-none` | 603 passed, 4 failed |
| `VARIANT=cookie-name` | 90 of 90 passed |
| `VARIANT=cookie-domain` | 12 of 12 passed |
| `VARIANT=cookie-domain-sys` | 12 of 12 passed |
| mutations | 121 of 121 in PHP and 20 of 20 in TypeScript caught |

The failures of the cross-site variants are the ones named in
[Variants](#variants).

The browser tests do not cover:

- "This preview is not available." from the Preview module itself and
  from the workspace preview itself. Only a backend user without any
  workspace would get it, and the backend opens neither for such a user.
  A test checks that the token route refuses this user.
