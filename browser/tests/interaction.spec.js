// Every way to the next page and every form of the mini site, inside the preview frame with a token.
// The user and the workspace come from the project in playwright.config.js.
// A failing test lists the last requests of the page.
import { expect, test } from '../support/fixtures.js';
import { hideToken, openPreviewModule, previewFrame, withTimeLimit } from '../support/preview.js';

const NAVIGATION_PAGE = 9252;
const NAVIGATION = 'Navigation hidden page';
const FORMS_PAGE = 9254;
const FORMS = 'Forms hidden page';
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
  ? `"${state.heading}" by ${state.authenticatedBy}, workspace ${state.workspace}${state.results ? `, ${state.results}` : ''}`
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

test.describe('Navigation', () => {
  test.beforeEach(() => openModule(NAVIGATION_PAGE, NAVIGATION));

  for (const id of WAYS_TO_HIDDEN) {
    test(`#${id}`, async () => {
      await click(`#${id}`);
      await expectShownWithToken('Hidden');
    });
  }

  test('#redirect-visible', async () => {
    await click('#redirect-visible');
    await expectShownWithToken('Visible');
  });

  test('#anchor-only stays on the page', async () => {
    const before = previewFrame(page).url();
    await click('#anchor-only');
    await page.waitForTimeout(800);
    const state = await expectShownWithToken(NAVIGATION);
    expect(state.url.split('#')[0]).toBe(before.split('#')[0]);
  });

  test('#reload', async () => {
    await click('#reload');
    await page.waitForTimeout(800);
    await expectShownWithToken(NAVIGATION);
  });

  test('back after a link', async () => {
    await click('#link');
    await expectShownWithToken('Hidden');
    await previewFrame(page).evaluate(() => history.back());
    await expectShownWithToken(NAVIGATION);
  });

  test('#link-blank: a new tab is no preview', async ({ backendUser }) => {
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

  test('#other-host: the frame opens the host of the backend without a token, the backend stays open', async () => {
    await click('#other-host');
    await page.waitForTimeout(3000);
    const frame = previewFrame(page);
    const state = frame ? await readState(frame) : null;
    expect(state?.authenticatedBy, describe(state)).not.toBe('token');
    expect(page.url()).toContain('/typo3/');
  });
});

test.describe('Forms', () => {
  test.beforeEach(() => openModule(FORMS_PAGE, FORMS));

  const forms = [
    { id: 'get', title: 'form #get', name: NAME, answer: 'GET' },
    { id: 'post', title: 'form #post', name: NAME, answer: 'POST' },
    { id: 'redirect', title: 'form #redirect', name: NAME, answer: 'SAVED after redirect' },
    { id: 'post', title: 'form #post with a missing name', name: '', answer: 'ERROR' },
  ];
  for (const form of forms) {
    test(form.title, async () => {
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
});
