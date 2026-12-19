// BE/cookieDomain or SYS/cookieDomain covers the backend and the token site (VARIANT=cookie-domain, cookie-domain-sys).
// The browser sends the cookie of the backend to both, so no preview needs a token: each way shows a hidden page with
// the cookie, and the backend never asks for a token.
import { about, checks, expect, test } from '../support/fixtures.js';
import * as env from '../support/env.js';
import { TOKEN_PARAMETER, openPreviewModule, previewFrame } from '../support/preview.js';
import { VIEW, expectViewReady, isLiveFrame, openWindow, readFrames, readShownPage } from '../support/windows.js';

const HIDDEN = 9212;
const NAVIGATION_PAGE = 9252;

let backend;
let workspace;
let live;
let tokens = [];
test.beforeAll(async ({ backendUser, miniWorkspace }) => {
  backend = backendUser;
  workspace = String(miniWorkspace);
  live = workspace === '0';
  backend.context.on('request', (request) => {
    if (/preview\/token/.test(request.url()) || request.url().includes(TOKEN_PARAMETER)) tokens.push(request.url().split('?')[0]);
  });
});
test.beforeEach(() => {
  tokens = [];
});
test.afterEach(() => {
  expect(tokens, 'requests for or with a token').toEqual([]);
});

const moduleFrame = () => backend.page.frameLocator('#typo3-contentIframe');

function expectShownWithCookie(page, heading) {
  expect(page).toMatchObject({ heading, authenticatedBy: 'cookie', workspace });
  expect(page.url.startsWith(`${env.site}/mini/`), `on the token site: ${page.url}`).toBe(true);
}

test.describe('Cookie on both hosts', about('The cookie of the backend reaches the token site. Each way shows the hidden page with the cookie, in the workspace of the user, and no request asks for or carries a token.', 'preview-module'), () => {
  test('preview module', checks('The preview module shows the hidden page with the cookie.'), async () => {
    await openPreviewModule(backend.page, HIDDEN);
    expectShownWithCookie((await readShownPage(backend.page))?.page, 'Hidden');
  });

  test('next page in the frame', checks('A link in the frame of the preview module opens the hidden page with the cookie.'), async () => {
    await openPreviewModule(backend.page, NAVIGATION_PAGE);
    expectShownWithCookie((await readShownPage(backend.page))?.page, 'Navigation hidden page');
    await previewFrame(backend.page).click('#link');
    await expect.poll(async () => (await readFrames(backend.page)).find((frame) => !isLiveFrame(frame))?.heading).toBe('Hidden');
    expectShownWithCookie((await readShownPage(backend.page))?.page, 'Hidden');
  });

  const buttons = {
    'page-module': `/typo3/module/web/layout?id=${HIDDEN}`,
    'list-module': `/typo3/module/content/records?id=${HIDDEN}`,
    'view-button': `/typo3/module/page-preview?id=${HIDDEN}`,
  };
  for (const [way, path] of Object.entries(buttons)) {
    test(`"View" opens the page: ${way}`, checks('Live, the window has the address of the page itself. In a workspace it is the workspace preview: both frames work with the cookie, the live frame shows no draft.', way), async () => {
      await backend.page.goto(env.backend + path);
      await expectViewReady(moduleFrame().locator(VIEW).first());
      const shown = await openWindow(backend.context, () => moduleFrame().locator(VIEW).first().click(), !live);
      if (live) {
        expect(shown.address).toBe(`${env.site}/mini/pages/hidden`);
      } else {
        expect(new URL(shown.address).pathname).toBe('/typo3/workspace/preview-control');
        expect(shown.live.url.startsWith(`${env.site}/mini/`), `live frame: ${shown.live.url}`).toBe(true);
      }
      expectShownWithCookie(shown.page, 'Hidden');
    });
  }
});
