// One rule for every way into the preview. The same pages are opened through each way of the backend that shows a
// page of the site: the preview module, its "View" button, "View webpage" in the page and list module and "Show" in
// the context menu of the page tree. Each way has to show each page the same way, with the same means:
//
// - a page that a visitor does not see, on another host than the backend: with a token, in a frame;
// - a page that a visitor sees: live directly, as for a visitor; in a workspace with a token;
// - a page on the host of the backend: with the cookie of the backend session, never with a token.
//
// The user and the workspace come from the project in playwright.config.js. "View" in the edit form is left out,
// as it saves the record first; backend-buttons.spec.js tests it.
import { about, checks, expect, test } from '../support/fixtures.js';
import * as env from '../support/env.js';
import { TOKEN_PARAMETER, openPreviewModule } from '../support/preview.js';
import { VIEW, expectViewReady, openWindow, readShownPage } from '../support/windows.js';

const PAGES = [
  { name: 'hidden page', id: 9212, heading: 'Hidden', live: 'token' },
  { name: 'page with a start time in the future', id: 9215, heading: 'Scheduled', live: 'token' },
  { name: 'page for a frontend group', id: 9218, heading: 'Frontend group only', live: 'token' },
  { name: 'visible page', id: 9211, heading: 'Visible', live: 'visitor' },
  { name: 'hidden page on the host of the backend', id: 9312, heading: 'Hidden', live: 'cookie' },
];

// "authenticated by" of the debug panel of the mini site
const AUTHENTICATED_BY = { token: 'token', visitor: 'nobody (visitor)', cookie: 'cookie' };

let backend;
let workspace;
let live;
test.beforeAll(async ({ backendUser, miniWorkspace }) => {
  backend = backendUser;
  workspace = String(miniWorkspace);
  live = workspace === '0';
});

const moduleFrame = () => backend.page.frameLocator('#typo3-contentIframe');

async function openModule(path) {
  await backend.page.goto(`${env.backend}${path}`);
  await expectViewReady(moduleFrame().locator(VIEW).first());
}

const clickView = () => openWindow(backend.context, () => moduleFrame().locator(VIEW).first().click());

// Each way opens a page and returns what it shows: { address of the window or null, page: the frame with the page }
const WAYS = {
  'preview-module': async (id) => {
    await openPreviewModule(backend.page, id);
    const shown = await readShownPage(backend.page);
    expect(shown, 'the preview module shows the page').toBeTruthy();
    return { address: null, ...shown };
  },
  'view-button': async (id) => {
    await openModule(`/typo3/module/page-preview?id=${id}`);
    return clickView();
  },
  'page-module': async (id) => {
    await openModule(`/typo3/module/web/layout?id=${id}`);
    return clickView();
  },
  'list-module': async (id) => {
    await openModule(`/typo3/module/content/records?id=${id}`);
    return clickView();
  },
  'context-menu': async (id) => {
    await openModule(`/typo3/module/web/layout?id=${id}`);
    await backend.page.locator(`[role="treeitem"][data-id="${id}"]`).click({ button: 'right' });
    const show = backend.page.getByRole('menuitem', { name: 'Show', exact: true });
    return openWindow(backend.context, () => show.click());
  },
};

/** How the page has to be shown: by token, as a visitor or by cookie. */
const expectedMeans = (page) => (!live && page.live === 'visitor' ? 'token' : page.live);

/** The parts of what a way shows that have to be equal for all ways. */
const outcome = (shown) => ({
  'authenticated by': shown.page.authenticatedBy,
  heading: shown.page.heading,
  workspace: shown.page.workspace,
  host: new URL(shown.page.url).host,
  'token in the frame': new URL(shown.page.url).searchParams.has(TOKEN_PARAMETER),
});

// What each way showed, by page, for the last test of each page
const outcomes = new Map();

for (const page of PAGES) {
  test.describe(page.name, about(`Page ${page.id} "${page.heading}" through each way of the backend. Live it has to be shown ${{ token: 'with a token', visitor: 'directly, as for a visitor', cookie: 'with the cookie' }[page.live]}${page.live === 'cookie' ? '' : ', in a workspace with a token'}. At the end all ways have to agree.`), () => {
    for (const [way, open] of Object.entries(WAYS)) {
      test(`${way}`, checks(`The page through "${way}" is shown by ${expectedMeans(page) === 'visitor' ? 'nobody, as for a visitor' : `the ${expectedMeans(page)}`}, with its heading, in the workspace of the user; no address of a window has a token.`, way), async () => {
        const shown = await open(page.id);
        const means = expectedMeans(page);
        const seen = outcome(shown);
        test.info().annotations.push({ type: 'result', description: `${shown.address ? `window ${new URL(shown.address).pathname}, ` : ''}${JSON.stringify(seen)}` });
        if (!outcomes.has(page.id)) outcomes.set(page.id, {});
        outcomes.get(page.id)[way] = seen;

        if (shown.address) {
          expect(shown.address, 'the address of the window has no token').not.toContain(`${TOKEN_PARAMETER}=`);
        }
        expect(seen['authenticated by'], 'shown by').toBe(AUTHENTICATED_BY[means]);
        expect(seen['token in the frame'], 'token in the address of the frame').toBe(means === 'token');
        expect(seen.heading).toBe(page.heading);
        expect(seen.workspace, 'workspace').toBe(means === 'visitor' ? '0' : workspace);
        expect(seen.host, 'host of the page').toBe(new URL(page.live === 'cookie' ? env.backend : env.site).host);
      });
    }

    test('all ways agree', checks(`Each way of the backend showed the ${page.name} in the same way.`, 'all-ways'), () => {
      const byWay = outcomes.get(page.id) ?? {};
      const missing = Object.keys(WAYS).filter((way) => !(way in byWay));
      expect(missing, 'ways that showed nothing').toEqual([]);
      const distinct = [...new Set(Object.values(byWay).map((seen) => JSON.stringify(seen)))];
      expect(distinct.length, `what the ways showed:\n${Object.entries(byWay).map(([way, seen]) => `  ${way}: ${JSON.stringify(seen)}`).join('\n')}`).toBe(1);
    });
  });
}
