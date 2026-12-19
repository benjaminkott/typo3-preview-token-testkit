// Every way to the next page and every form of the mini site, inside the preview frame with a token.
// The user and the workspace come from the project in playwright.config.js.
// A failing test lists the last requests of the page.
import { about, checks, expect, test } from '../support/fixtures.js';
import { NOT_AVAILABLE, expectDeniedInFrame } from '../support/denial.js';
import { password, site } from '../support/env.js';
import { askForToken, hideToken, openPreviewModule, previewFrame, TOKEN_PARAMETER, withTimeLimit } from '../support/preview.js';

const NAVIGATION_PAGE = 9252;
const NAVIGATION = 'Navigation hidden page';
const FORMS_PAGE = 9254;
const FORMS = 'Forms hidden page';
const LOGIN_PAGE = 9271;
const LOGIN = 'Login hidden page';
const SEARCH_PAGE = 9273;
const SEARCH = 'Search hidden page';
const FRONTEND_USER = 'member';
// Links and scripts of the navigation page that lead to the page "Hidden"
const WAYS_TO_HIDDEN = ['link', 'link-anchor', 'shortcut', 'redirect-record', 'link-top', 'script', 'script-replace', 'script-form'];
// Characters that have to survive the encoding of a form
const NAME = 'Ada & Grace <3';
const MESSAGE = '50 % + grüße? #1=x';

let page;
let workspace;
let network = [];
const startedAt = Date.now();
const elapsed = () => `${((Date.now() - startedAt) / 1000).toFixed(1)}s`;

test.beforeAll(async ({ backendUser, miniWorkspace }) => {
  page = backendUser.page;
  workspace = String(miniWorkspace);
  const shorten = (url) => hideToken(url).slice(0, 160);
  page.on('response', (response) => {
    if (response.request().resourceType() === 'document' || /preview\/token/.test(response.url())) {
      network.push(`${elapsed()} ${response.status()} ${shorten(response.url())}`);
    }
  });
  page.on('requestfailed', (request) => network.push(`${elapsed()} failed ${request.failure()?.errorText} ${shorten(request.url())}`));
});

test.beforeEach(() => {
  network = [];
});

test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) {
    await testInfo.attach('requests', { body: network.join('\n'), contentType: 'text/plain' });
  }
});

/** What a frame shows: heading, how the preview was authenticated, workspace, address and form results. */
function readState(frame) {
  return withTimeLimit(frame.evaluate(() => ({
    heading: document.querySelector('h1')?.innerText ?? document.body.innerText.slice(0, 80),
    authenticatedBy: JSON.parse(document.querySelector('#debug')?.textContent ?? 'null')?.preview['authenticated by'] ?? '-',
    frontendUser: JSON.parse(document.querySelector('#debug')?.textContent ?? 'null')?.['frontend user'].name ?? '-',
    workspace: document.querySelector('#ws')?.innerText ?? '-',
    url: location.href,
    results: [...document.querySelectorAll('.result,.error')].map((element) => element.innerText).join(' / '),
  })), 1500, 'no state').catch(() => null);
}

/** Reads the preview frame until wanted(state) is true, at most 7 seconds. Returns the last state. */
async function waitForState(wanted) {
  const end = Date.now() + 7000;
  let state = null;
  while (Date.now() < end) {
    const frame = previewFrame(page);
    state = frame ? await readState(frame) : null;
    if (state && wanted(state)) return state;
    await page.waitForTimeout(200);
  }
  return state;
}

const describe = (state) => (state
  ? `"${state.heading}" by ${state.authenticatedBy}, workspace ${state.workspace}, frontend user ${state.frontendUser}${state.results ? `, ${state.results}` : ''}`
  : 'nothing');

/** The frame shows the page `heading` with a token, in the workspace of the user. */
const shownWithToken = (heading) => (state) => state.heading === heading
  && state.authenticatedBy === 'token'
  && state.workspace === workspace;

async function expectShownWithToken(heading) {
  const state = await waitForState(shownWithToken(heading));
  expect(state && shownWithToken(heading)(state), describe(state)).toBe(true);
  return state;
}

/** Opens the preview module and waits until the frame shows the page `heading`. */
async function openModule(pageId, heading) {
  await openPreviewModule(page, pageId);
  const state = await waitForState((s) => s.heading === heading);
  expect(state?.heading, `the module shows ${describe(state)}`).toBe(heading);
  await page.waitForTimeout(400);
}

const click = (selector) => previewFrame(page).click(selector);

/** Records the documents that the browser requests from now on, in every tab and frame. */
function recordDocuments(context) {
  const requests = [];
  const listener = (request) => request.isNavigationRequest() && requests.push(request);
  context.on('request', listener);
  return { requests, stop: () => context.off('request', listener) };
}

const carriesToken = (request) => `${request.url()} ${request.postData() ?? ''}`.includes(TOKEN_PARAMETER);

test.describe('Navigation', about('Every way from the hidden navigation page (52) to the next page, inside the frame of the preview module. Each new page has to show with a token, in the workspace of the user.', 'preview-module'), () => {
  test.beforeEach(() => openModule(NAVIGATION_PAGE, NAVIGATION));

  for (const id of WAYS_TO_HIDDEN) {
    test(`#${id}`, checks(`The way "#${id}" (${{ link: 'a link', 'link-anchor': 'a link with an anchor', shortcut: 'a shortcut page', 'redirect-record': 'a redirect record', 'link-top': 'a link with target _top', script: 'location.assign()', 'script-replace': 'location.replace()', 'script-form': 'form.submit() with GET' }[id]}) leads to the page "Hidden", shown with a token.`), async () => {
      await click(`#${id}`);
      await expectShownWithToken('Hidden');
    });
  }

  test('double click on #link', checks('A double click on a link leads to the page "Hidden", shown with a token, and the frame stays on it.'), async () => {
    await previewFrame(page).dblclick('#link');
    await expectShownWithToken('Hidden');
    await page.waitForTimeout(1500);
    await expectShownWithToken('Hidden');
  });

  test('#redirect-visible', checks('A redirect record with t3://page leads to the page "Visible", shown with a token.'), async () => {
    await click('#redirect-visible');
    await expectShownWithToken('Visible');
  });

  test('#anchor-only stays on the page', checks('A link to an anchor of the same page does not load a page and keeps the token.'), async () => {
    const before = previewFrame(page).url();
    await click('#anchor-only');
    await page.waitForTimeout(800);
    const state = await expectShownWithToken(NAVIGATION);
    expect(state.url.split('#')[0]).toBe(before.split('#')[0]);
  });

  test('#reload', checks('location.reload() shows the page again with a token.'), async () => {
    await click('#reload');
    await page.waitForTimeout(800);
    await expectShownWithToken(NAVIGATION);
  });

  test('back after a link', checks('history.back() after a link shows the navigation page again with a token.'), async () => {
    await click('#link');
    await expectShownWithToken('Hidden');
    await previewFrame(page).evaluate(() => history.back());
    await expectShownWithToken(NAVIGATION);
  });

  /** Goes one step in the history of the frame and waits for the page. */
  async function goInHistory(steps, heading, step) {
    await previewFrame(page).evaluate((delta) => history.go(delta), steps);
    const state = await waitForState(shownWithToken(heading));
    expect(state && shownWithToken(heading)(state), `${step}: ${describe(state)}`).toBe(true);
    await page.waitForTimeout(500);
  }

  test('two links, back twice and forward', checks('From the hidden navigation page (A) a link to the visible one (B) and from there to the page "Hidden" (C). Back shows B, back again shows A, and forward shows B, each with a token.'), async () => {
    await click('#other-navigation');
    await expectShownWithToken('Navigation visible page');
    // The core renders no link to a hidden page on this page, but the redirect record leads to it
    await click('#redirect-record');
    await expectShownWithToken('Hidden');
    await page.waitForTimeout(500);
    await goInHistory(-1, 'Navigation visible page', 'first step back');
    await goInHistory(-1, NAVIGATION, 'second step back');
    await goInHistory(1, 'Navigation visible page', 'forward');
  });

  test('a link, a reload, back and forward', checks('From the hidden navigation page (A) a link to the page "Hidden" (B), then a reload. Back shows A, and forward shows B, each with a token.'), async () => {
    await click('#link');
    const before = await expectShownWithToken('Hidden');
    await previewFrame(page).evaluate(() => location.reload());
    const reloaded = (state) => shownWithToken('Hidden')(state) && state.url !== before.url;
    const state = await waitForState(reloaded);
    expect(state && reloaded(state), `after the reload: ${describe(state)}`).toBe(true);
    await page.waitForTimeout(500);
    await goInHistory(-1, NAVIGATION, 'back');
    await goInHistory(1, 'Hidden', 'forward');
  });

  test('#link-blank: a new tab is no preview', checks('A link with target _blank opens a tab without a token, which does not show the hidden page.'), async ({ backendUser }) => {
    const [tab] = await Promise.all([
      backendUser.context.waitForEvent('page', { timeout: 6000 }),
      click('#link-blank'),
    ]);
    try {
      await tab.waitForLoadState();
      await tab.waitForTimeout(500);
      const state = await readState(tab.mainFrame());
      expect(state?.authenticatedBy, describe(state)).not.toBe('token');
      expect(state?.heading, describe(state)).not.toBe('Hidden');
      expect(tab.url()).not.toContain('__t3ct');
    } finally {
      await tab.close();
    }
  });

  test('#other-host: the frame opens the host of the backend without a token, the backend stays open', checks('A link to the hidden page of the other host gets no token there; the backend stays open.'), async () => {
    await click('#other-host');
    await page.waitForTimeout(3000);
    const frame = previewFrame(page);
    const state = frame ? await readState(frame) : null;
    expect(state?.authenticatedBy, describe(state)).not.toBe('token');
    expect(page.url()).toContain('/typo3/');
  });

  // The CSP of the backend (frame-src) does not let the frame load another website, so usually no request leaves
  test('#external: another website gets no token', checks('A link to another website: the backend answers the token request with no address, no request out carries a token, and the backend stays open.'), async ({ backendUser }) => {
    const sent = [];
    await backendUser.context.route('https://example.com/**', async (route) => {
      const headers = await route.request().allHeaders();
      sent.push(`${route.request().url()} referer ${headers.referer ?? '-'}`);
      await route.fulfill({ contentType: 'text/html', body: '<h1>Another website</h1>' });
    });
    try {
      const answer = page.waitForResponse((response) => /preview\/token/.test(response.url())
        && (response.request().postData() ?? '').includes('https://example.com/'));
      await click('#external');
      expect(await (await answer).json()).toEqual({ address: null });
      await page.waitForTimeout(1500);
      expect(sent.filter((line) => line.includes(TOKEN_PARAMETER)).map(hideToken)).toEqual([]);
      expect(page.url()).toContain('/typo3/');
    } finally {
      await backendUser.context.unroute('https://example.com/**');
    }
  });

  test('#back after #other-navigation', checks('A link to the visible navigation page and then a button with history.back(): both pages show with a token.'), async () => {
    await click('#other-navigation');
    await expectShownWithToken('Navigation visible page');
    await click('#back');
    await expectShownWithToken(NAVIGATION);
  });
});

test.describe('Forms', about('The forms of the hidden forms page (54), sent inside the frame of the preview module, with values that need encoding (& < % + ü ? #).', 'preview-module'), () => {
  test.beforeEach(() => openModule(FORMS_PAGE, FORMS));

  const forms = [
    { id: 'get', title: 'form #get', name: NAME, answer: 'GET' },
    { id: 'post', title: 'form #post', name: NAME, answer: 'POST' },
    { id: 'redirect', title: 'form #redirect', name: NAME, answer: 'SAVED after redirect' },
    { id: 'post', title: 'form #post with a missing name', name: '', answer: 'ERROR' },
  ];
  for (const form of forms) {
    test(form.title, checks(form.name === ''
      ? 'The POST form without a name shows the validation error, with a token.'
      : `The Extbase form "#${form.id}" (${{ get: 'GET', post: 'POST', redirect: 'POST, then a redirect' }[form.id]}) arrives with all values unchanged; the answer shows with a token.`), async () => {
      const element = previewFrame(page).locator(`#${form.id}`);
      await element.locator('input[type=text]').fill(form.name);
      await element.locator('select').selectOption('live');
      await element.locator('textarea').fill(MESSAGE);
      await element.locator('input[type=submit]').click();
      const expected = form.name === ''
        ? (results) => results.startsWith('ERROR')
        : (results) => results === `${form.answer}: name=[${NAME}] topic=[live] message=[${MESSAGE}]`;
      const answered = (state) => shownWithToken(FORMS)(state) && expected(state.results);
      const state = await waitForState(answered);
      expect(state && answered(state), describe(state)).toBe(true);
    });
  }

  test('double click on the submit button of form #post', checks('A double click on the submit button of the POST form ends on its answer, shown with a token, and the frame stays on it.'), async () => {
    const element = previewFrame(page).locator('#post');
    await element.locator('input[type=text]').fill(NAME);
    await element.locator('input[type=submit]').dblclick();
    const answered = (state) => shownWithToken(FORMS)(state) && state.results.startsWith(`POST: name=[${NAME}]`);
    for (const moment of ['after the double click', '1.5 seconds later']) {
      const state = await waitForState(answered);
      expect(state && answered(state), `${moment}: ${describe(state)}`).toBe(true);
      await page.waitForTimeout(1500);
    }
  });

  for (const method of ['POST', 'GET']) {
    // TYPO3 ignores utm_source in the address, so the page shows without a cHash
    const field = 'utm_source';

    /** Gives the submit button of the form #post a name and sends the form with `method`. */
    const nameButton = () => previewFrame(page).evaluate(([get, name]) => {
      const form = document.querySelector('#post');
      form.querySelector('input[type=submit]').name = name;
      if (!get) return;
      form.method = 'get';
      form.action = location.pathname;
      for (const element of form.elements) element.disabled = element.type !== 'submit';
    }, [method === 'GET', field]);

    /** How often each request of the form has the value of the button and the token. */
    const fieldsOf = (requests) => requests
      .map((request) => `${new URL(request.url()).search.slice(1)}&${request.postData() ?? ''}`.split('&').map((pair) => pair.split('=')[0]))
      .filter((names) => names.includes(field))
      .map((names) => ({ button: names.filter((name) => name === field).length, token: names.filter((name) => name === TOKEN_PARAMETER).length }));

    test(`double click on the submit button, ${method}: each field once`, checks(`A double click on a submit button with a name sends a ${method} form. Each request has the value of the button and the token once, as without a double click, and the frame shows the answer.`), async ({ backendUser }) => {
      await nameButton();
      const documents = recordDocuments(backendUser.context);
      try {
        await previewFrame(page).locator('#post input[type=submit]').dblclick();
        await expect.poll(() => documents.requests.length, { message: 'the form is sent' }).toBeGreaterThan(0);
        // The second click of the double click comes with its own token
        await page.waitForTimeout(1000);
        const sent = fieldsOf(documents.requests);
        expect(sent).toEqual(sent.map(() => ({ button: 1, token: 1 })));
        expect(sent.length).toBeGreaterThan(0);
      } finally {
        documents.stop();
      }
      await expectShownWithToken(FORMS);
    });

    test(`${method} form sent twice while the page stays: each field once`, checks(`The answer to a ${method} form is 204, so the page stays in the frame, as with a download. The editor sends the form again: the second request has the value of the button and the token once too.`), async ({ backendUser }) => {
      await nameButton();
      const isAnswer = (url) => url.origin === site && url.searchParams.has(TOKEN_PARAMETER);
      const noContent = (route) => route.fulfill({ status: 204 });
      const documents = recordDocuments(backendUser.context);
      await backendUser.context.route(isAnswer, noContent);
      try {
        for (const times of [1, 2]) {
          await previewFrame(page).locator('#post input[type=submit]').click();
          await expect.poll(() => fieldsOf(documents.requests).length, { message: `the form is sent, time ${times}` }).toBe(times);
          await page.waitForTimeout(300);
        }
        expect(fieldsOf(documents.requests)).toEqual([{ button: 1, token: 1 }, { button: 1, token: 1 }]);
      } finally {
        documents.stop();
        await backendUser.context.unroute(isAnswer, noContent);
      }
    });
  }
  test('double click on the submit button: no more requests than without a token', checks('A double click sends the POST form at most as often as on the host of the backend, where the page has no script of the preview.'), async ({ backendUser }) => {
    const numbers = {};
    for (const [host, pageId] of [['with a token', FORMS_PAGE], ['with the cookie', FORMS_PAGE + 100]]) {
      await openModule(pageId, FORMS);
      const documents = recordDocuments(backendUser.context);
      try {
        const element = previewFrame(page).locator('#post');
        await element.locator('input[type=text]').fill(NAME);
        await element.locator('input[type=submit]').dblclick();
        const state = await waitForState((s) => s.results.startsWith(`POST: name=[${NAME}]`));
        expect(state?.results, `${host}: ${describe(state)}`).toContain(`POST: name=[${NAME}]`);
        await page.waitForTimeout(1500);
        numbers[host] = documents.requests.filter((request) => request.method() === 'POST').length;
      } finally {
        documents.stop();
      }
    }
    test.info().annotations.push({ type: 'result', description: JSON.stringify(numbers) });
    expect(numbers['with a token']).toBeGreaterThan(0);
    expect(numbers['with a token'], JSON.stringify(numbers)).toBeLessThanOrEqual(numbers['with the cookie']);
  });

  test('form #post-blank: a new tab is no preview', checks('A POST form with target _blank opens a tab; neither the address nor the sent values carry a token, and the tab is no preview.'), async ({ backendUser }) => {
    const documents = recordDocuments(backendUser.context);
    const [tab] = await Promise.all([
      backendUser.context.waitForEvent('page', { timeout: 6000 }),
      previewFrame(page).locator('#post-blank input[type=submit]').click(),
    ]);
    try {
      await tab.waitForLoadState();
      await tab.waitForTimeout(500);
      const state = await readState(tab.mainFrame());
      expect(state?.authenticatedBy, describe(state)).not.toBe('token');
      const sent = documents.requests.filter((request) => request.frame().page() === tab);
      expect(sent.map((request) => request.method())).toContain('POST');
      expect(sent.filter(carriesToken).map((request) => hideToken(request.url()))).toEqual([]);
    } finally {
      documents.stop();
      await tab.close();
    }
  });

  test('form #post-other-host: the other host gets no token, the backend stays open', checks('A POST form to the other host: the request carries no token, the frame is no preview with a token, the backend stays open.'), async ({ backendUser }) => {
    const documents = recordDocuments(backendUser.context);
    try {
      await previewFrame(page).locator('#post-other-host input[type=submit]').click();
      await page.waitForTimeout(3000);
      const sent = documents.requests.filter((request) => request.method() === 'POST');
      expect(sent.map((request) => hideToken(request.url()))).toEqual([expect.stringContaining('/pages/hidden')]);
      expect(sent.filter(carriesToken).map((request) => hideToken(request.url()))).toEqual([]);
      const frame = previewFrame(page);
      const state = frame ? await readState(frame) : null;
      expect(state?.authenticatedBy, describe(state)).not.toBe('token');
      expect(page.url()).toContain('/typo3/');
    } finally {
      documents.stop();
    }
  });

  test('Form framework: two steps, the summary and the confirmation', checks('An EXT:form form: step 1, step 2, the summary with the entered values and the confirmation, each shown with a token.'), async () => {
    const form = () => previewFrame(page).locator('form[id^="two-steps"]');
    await form().locator('input[name$="[name]"]').fill(NAME);
    await form().getByRole('button', { name: /next/i }).click();
    await expect(form().locator('textarea[name$="[message]"]')).toBeVisible();
    await expectShownWithToken(FORMS);
    await form().locator('textarea[name$="[message]"]').fill(MESSAGE);
    await form().getByRole('button', { name: /next/i }).click();
    await expect(form()).toContainText(NAME);
    await expect(form()).toContainText(MESSAGE);
    await expectShownWithToken(FORMS);
    await form().getByRole('button', { name: /submit/i }).click();
    await expect(previewFrame(page).locator('body')).toContainText('FORM FRAMEWORK: sent');
    await expectShownWithToken(FORMS);
  });

  test('Form framework: a missing name keeps the first step', checks('The EXT:form form without a name stays on step 1, shown with a token.'), async () => {
    const form = () => previewFrame(page).locator('form[id^="two-steps"]');
    await form().getByRole('button', { name: /next/i }).click();
    await page.waitForTimeout(800);
    await expect(form().locator('input[name$="[name]"]')).toBeVisible();
    await expectShownWithToken(FORMS);
  });
});

test.describe('No token', about('The backend gives the frame of the preview module no token for the next page. The frame opens the address with an empty token, and the site answers 403 with a message. Neither the live page nor "Page not found" shows.', 'preview-module'), () => {
  const TOKEN_ROUTE = /preview\/token/;
  const LIMIT = 20; // tokens per minute and preview window
  const HIDDEN_PATH = '/mini/pages/hidden';
  const NAVIGATION_PATH = '/mini/interaction/navigation-hidden-page';
  const FORMS_PATH = '/mini/interaction/forms-hidden-page';

  /** The token route answers as given from now on, until the end of the test. */
  const answerTokenRoute = (answer) => page.route(TOKEN_ROUTE, answer);
  const refuse = (route) => route.fulfill({ status: 403, json: { address: null } });
  test.afterEach(() => page.unroute(TOKEN_ROUTE));

  const submit = async (id) => {
    const form = previewFrame(page).locator(`#${id}`);
    await form.locator('input[type=text]').fill(NAME);
    await form.locator('input[type=submit]').click();
  };
  // What leaves the page, the page it starts on and the path it leads to. location.reload() sends the used token
  // again, so it is tested like history.back() below.
  const ways = [
    ['a link', () => click('#link'), NAVIGATION_PAGE, NAVIGATION, HIDDEN_PATH],
    ['a link to a visible page', () => click('#other-navigation'), NAVIGATION_PAGE, NAVIGATION, '/mini/interaction/navigation-visible-page'],
    ['location.assign()', () => click('#script'), NAVIGATION_PAGE, NAVIGATION, HIDDEN_PATH],
    ['location.replace()', () => click('#script-replace'), NAVIGATION_PAGE, NAVIGATION, HIDDEN_PATH],
    ['form.submit()', () => click('#script-form'), NAVIGATION_PAGE, NAVIGATION, HIDDEN_PATH],
    ['a GET form', () => submit('get'), FORMS_PAGE, FORMS, FORMS_PATH],
    ['a POST form', () => submit('post'), FORMS_PAGE, FORMS, FORMS_PATH],
  ];
  for (const [name, leave, pageId, heading, path] of ways) {
    test(`the backend refuses the token: ${name}`, checks(`The token route answers 403, then ${name} leaves the page: the frame shows "${NOT_AVAILABLE}" with 403. The denial page asks for a token once more, not again and again.`), async () => {
      await openModule(pageId, heading);
      let requests = 0;
      await answerTokenRoute((route) => {
        requests++;
        return refuse(route);
      });
      await leave();
      await expectDeniedInFrame(page, NOT_AVAILABLE, path, true);
      expect(requests, 'requests to the token route').toBe(2);
    });
  }

  const failures = {
    'answers 500': (route) => route.fulfill({ status: 500, body: 'error' }),
    'cannot be reached': (route) => route.abort(),
  };
  for (const [name, answer] of Object.entries(failures)) {
    test(`the token route ${name}: a link`, checks(`The token route ${name}, then a click on a link: the frame shows "${NOT_AVAILABLE}" with 403.`), async () => {
      await openModule(NAVIGATION_PAGE, NAVIGATION);
      await answerTokenRoute(answer);
      await click('#link');
      await expectDeniedInFrame(page, NOT_AVAILABLE, HIDDEN_PATH, true);
    });
  }

  // The address in the frame and in the history has a used token, so the site denies it before the frame asks for a
  // new one
  test('the backend refuses the token: location.reload()', checks(`The token route answers 403, then the page reloads itself: the frame shows "${NOT_AVAILABLE}" with 403.`), async () => {
    await openModule(NAVIGATION_PAGE, NAVIGATION);
    await answerTokenRoute(refuse);
    await click('#reload');
    await expectDeniedInFrame(page, NOT_AVAILABLE, NAVIGATION_PATH);
  });

  test('the backend refuses the token: back', checks(`A link to the page "Hidden", then the token route answers 403 and history.back() goes back: the frame shows "${NOT_AVAILABLE}" with 403.`), async () => {
    await openModule(NAVIGATION_PAGE, NAVIGATION);
    await click('#link');
    await expectShownWithToken('Hidden');
    await answerTokenRoute(refuse);
    await previewFrame(page).evaluate(() => history.back());
    await expectDeniedInFrame(page, NOT_AVAILABLE, NAVIGATION_PATH);
  });

  /** Opens the preview module, uses all tokens of a minute and counts the requests that reach the token route. */
  async function useAllTokens() {
    await openModule(NAVIGATION_PAGE, NAVIGATION);
    const counter = { requests: 0 };
    await answerTokenRoute((route) => {
      counter.requests++;
      return route.continue();
    });
    const frame = previewFrame(page);
    for (let number = 1; number <= LIMIT; number++) {
      expect(await askForToken(frame, frame.url().split('?')[0]), `request ${number}`).toMatch(/^TOKEN/);
    }
    return counter;
  }

  test(`limit: the link after ${LIMIT} tokens`, checks(`The page in the frame gets ${LIMIT} tokens, then a link is clicked: the frame shows "${NOT_AVAILABLE}" with 403. The denial page gets no token either: the backend window sends exactly ${LIMIT} requests.`), async () => {
    const counter = await useAllTokens();
    await click('#link');
    await expectDeniedInFrame(page, NOT_AVAILABLE, HIDDEN_PATH, true);
    expect(counter.requests, 'requests to the token route').toBe(LIMIT);
  });

  // The address in the frame has a used token, so the reload shows the denial page, which asks for a new token
  test(`limit: a reload after ${LIMIT} tokens`, checks(`The page in the frame gets ${LIMIT} tokens, then it is reloaded: the retry of the denial page counts too, so the frame shows "${NOT_AVAILABLE}" with 403.`), async () => {
    const counter = await useAllTokens();
    await click('#reload');
    await expectDeniedInFrame(page, NOT_AVAILABLE, NAVIGATION_PATH);
    expect(counter.requests, 'requests to the token route').toBe(LIMIT);
  });
});

test.describe('Login', about('The login of felogin on a hidden page (71), inside the frame of the preview module.', 'preview-module'), () => {
  test.beforeEach(() => openModule(LOGIN_PAGE, LOGIN));
  // The session of the frontend user must not reach the other tests
  test.afterEach(({ backendUser }) => backendUser.context.clearCookies({ name: 'fe_typo_user' }));

  test('felogin: log in, reload and log out', checks('The frontend user "member" logs in, the frame is reloaded, the user logs out. Each step shows the page with a token, and the frontend user is logged in until the logout.'), async () => {
    const loggedIn = (state) => shownWithToken(LOGIN)(state) && state.frontendUser === FRONTEND_USER;
    const loggedOut = (state) => shownWithToken(LOGIN)(state) && state.frontendUser === '-';
    const frame = previewFrame(page);
    await frame.locator('input[name="user"]').fill(FRONTEND_USER);
    await frame.locator('input[name="pass"]').fill(password);
    await frame.locator('form:has(input[name="user"]) [type=submit]').click();
    let state = await waitForState(loggedIn);
    expect(state && loggedIn(state), `after the login: ${describe(state)}`).toBe(true);

    await previewFrame(page).evaluate(() => location.reload());
    await page.waitForTimeout(800);
    state = await waitForState(loggedIn);
    expect(state && loggedIn(state), `after a reload: ${describe(state)}`).toBe(true);

    await previewFrame(page).locator('form:has(input[name="logintype"][value="logout"]) [type=submit]').click();
    state = await waitForState(loggedOut);
    expect(state && loggedOut(state), `after the logout: ${describe(state)}`).toBe(true);
  });
});

test.describe('Form with the session of the frontend user', about('A form on a hidden page (74) keeps its value in the session of the frontend user, as a shopping cart does, inside the frame of the preview module.', 'preview-module'), () => {
  const SESSION = 'Session hidden page';
  test.beforeEach(() => openModule(9274, SESSION));
  // The session must not reach the other tests
  test.afterEach(({ backendUser }) => backendUser.context.clearCookies({ name: 'fe_typo_user' }));

  test('the value stays after the redirect, a reload and another page', checks('The POST form stores the value and redirects. The page shows the value, again after a reload and after a visit of another page, each time with a token.'), async () => {
    const note = () => previewFrame(page)?.evaluate(() => document.querySelector('#session-note')?.innerText ?? null).catch(() => null);
    await previewFrame(page).locator('#session input[type=text]').fill(NAME);
    await previewFrame(page).locator('#session input[type=submit]').click();
    await expect.poll(note, { message: 'after the redirect', timeout: 10_000 }).toBe(NAME);
    await expectShownWithToken(SESSION);

    await previewFrame(page).evaluate(() => location.reload());
    await page.waitForTimeout(800);
    await expectShownWithToken(SESSION);
    await expect.poll(note, { message: 'after a reload', timeout: 10_000 }).toBe(NAME);

    const address = previewFrame(page).url().split('?')[0];
    await previewFrame(page).click('#main-menu a[href*="/mini/pages/visible"]');
    await expectShownWithToken('Visible');
    await previewFrame(page).evaluate((url) => { location.assign(url); }, address);
    await expectShownWithToken(SESSION);
    await expect.poll(note, { message: 'after another page', timeout: 10_000 }).toBe(NAME);
  });
});

test.describe('Search', about('indexed_search on a hidden page (73), inside the frame of the preview module. A visitor first puts the visible page (72) into the index.', 'preview-module'), () => {
  // A visitor puts the visible page into the search index
  test.beforeAll(async ({ visitor }) => {
    const tab = await visitor.newPage();
    await tab.goto(`${site}/mini/extensions/search-visible-page`);
    await tab.close();
  });
  test.beforeEach(() => openModule(SEARCH_PAGE, SEARCH));

  /** Searches in the preview frame and returns the titles of the results. */
  async function search(word) {
    const frame = previewFrame(page);
    await frame.locator('.tx-indexedsearch-searchbox-sword').fill(word);
    await frame.locator('.tx-indexedsearch-searchbox-button').click();
    await expect(previewFrame(page).locator('.tx-indexedsearch-res, .tx-indexedsearch-info-noresult').first()).toBeVisible();
    await expectShownWithToken(SEARCH);
    return previewFrame(page).locator('.tx-indexedsearch-title').allInnerTexts();
  }

  test('indexed_search finds the visible page', checks('A search for the word of the visible page finds it; the result page shows with a token.'), async () => {
    expect(await search('aquamarine')).toEqual(['Search visible page']);
  });

  test('indexed_search: the preview of a hidden page does not put it into the index', checks('A search for the word of the hidden page, which the preview has just shown, finds nothing.'), async () => {
    expect(await search('tangerine')).toEqual([]);
  });
});
