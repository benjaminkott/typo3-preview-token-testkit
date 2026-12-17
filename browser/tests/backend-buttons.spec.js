// The "View" buttons of the backend open a page in a new window. The user and the workspace come from the
// project in playwright.config.js.
//
// Live workspace: a hidden page on another host than the backend opens in the preview page of the backend
// (/typo3/preview), which shows it in a frame with a token. A visible page opens directly, as for a visitor.
// A page on the host of the backend opens directly, with the cookie.
// Other workspace: each page opens in the workspace preview (/typo3/workspace/preview-control): one frame
// with the version of the workspace, with a token on another host, and one frame with the live page, which
// gets no token.
// The token is never in the address of the window.
import { about, checks, expect, test } from '../support/fixtures.js';
import * as env from '../support/env.js';
import { TOKEN_PARAMETER, poll } from '../support/preview.js';

const HIDDEN = 9212;
const RENAMED = 9232; // visible; renamed in the workspace to "Renamed (new title)"
const CONTENT_HIDDEN_PAGE = 9242;
// "View" in the edit form saves the page before it opens the preview, so it gets a page of its own
const HIDDEN_FOR_THE_EDIT_FORM = 9221;
const HIDDEN_ON_BACKEND_HOST = 9312;
const VIEW = '.module-docheader [data-dispatch-action="TYPO3.WindowManager.localOpen"]';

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
  await expect(moduleFrame().locator(VIEW).first()).toBeVisible();
}

/** What each frame of a window shows that is a page of the mini site. */
const readFrames = (popup) => Promise.all(popup.frames().map((frame) => frame.evaluate(() => {
  const debug = document.querySelector('#debug');
  return {
    url: location.href,
    heading: document.querySelector('h1')?.innerText ?? document.body.innerText.slice(0, 60),
    authenticatedBy: debug ? JSON.parse(debug.textContent).preview['authenticated by'] : '-',
    workspace: document.querySelector('#ws')?.innerText ?? '-',
  };
}).catch(() => null))).then((frames) => frames.filter((frame) => frame?.url.includes('/mini/')));

const isLiveFrame = (frame) => frame.url.includes('ADMCMD_prev=LIVE');

/**
 * Clicks, waits for the new window and reads it: its address, the frame with the page (in a workspace the
 * frame of the workspace version) and in a workspace the frame with the live page. Closes the window.
 */
async function openWindow(click) {
  const [popup] = await Promise.all([backend.context.waitForEvent('page', { timeout: 10_000 }), click()]);
  try {
    await popup.waitForLoadState();
    const frames = await poll(async () => {
      const found = await readFrames(popup);
      const page = found.find((frame) => !isLiveFrame(frame) && frame.authenticatedBy !== '-');
      return page && (live || found.some(isLiveFrame)) ? found : null;
    });
    expect(frames, `the window ${popup.url()} shows the page`).toBeTruthy();
    return {
      address: popup.url(),
      page: frames.find((frame) => !isLiveFrame(frame) && frame.authenticatedBy !== '-'),
      live: frames.find(isLiveFrame),
    };
  } finally {
    await popup.close();
  }
}

const pathOf = (address) => new URL(address).pathname;

/** In a workspace: the window is the workspace preview, and its live frame gets no token. */
function expectWorkspacePreview(shown) {
  expect(pathOf(shown.address), 'address of the window').toBe('/typo3/workspace/preview-control');
  expect(shown.live, 'frame with the live page').toBeTruthy();
  expect(shown.live.url, 'the live frame has no token').not.toContain(`${TOKEN_PARAMETER}=`);
  expect(shown.live.authenticatedBy, 'the live frame has no token').not.toBe('token');
}

/** A page on the site: shown with a token in a frame, in the workspace of the user. */
function expectShownWithToken(shown, heading) {
  if (live) {
    expect(pathOf(shown.address), 'address of the window').toBe('/typo3/preview');
  } else {
    expectWorkspacePreview(shown);
  }
  expect(shown.address, 'the window has no token in its address').not.toContain(`${TOKEN_PARAMETER}=`);
  expect(shown.page.url.startsWith(`${env.site}/mini/`), `frame on the site: ${shown.page.url}`).toBe(true);
  expect(shown.page.authenticatedBy).toBe('token');
  expect(shown.page.heading).toBe(heading);
  expect(shown.page.workspace, 'workspace of the user').toBe(workspace);
}

const tokenOf = (shown) => new URL(shown.page.url).searchParams.get(TOKEN_PARAMETER);

test.describe('Page module', about('The "View" buttons of the backend open a page in a new window. Live, a hidden page opens through /typo3/preview with a token. In the workspace each button opens /typo3/workspace/preview-control: a frame with a token and a live frame without one.', 'page-module'), () => {
  test('"View webpage" of a hidden page', checks('The button in the page module opens the hidden page "Hidden" with a token, in the workspace of the user; the address of the window has no token.'), async () => {
    await openModule(`/typo3/module/web/layout?id=${HIDDEN}`);
    expectShownWithToken(await openWindow(() => moduleFrame().locator(VIEW).first().click()), 'Hidden');
  });

  test('"View webpage" of a visible page changed in the workspace', checks('Live, the visible page opens directly as a visitor, without a token. In the workspace it opens with a token and shows the new title, the live frame the old one.'), async () => {
    await openModule(`/typo3/module/web/layout?id=${RENAMED}`);
    const shown = await openWindow(() => moduleFrame().locator(VIEW).first().click());
    if (live) {
      // Everybody may see the page: it opens directly, without a token
      expect(shown.address).toBe(`${env.site}/mini/workspace/renamed`);
      expect(shown.page.authenticatedBy).toBe('nobody (visitor)');
      expect(shown.page.heading).toBe('Renamed');
    } else {
      expectShownWithToken(shown, 'Renamed (new title)');
      expect(shown.live.heading, 'the live frame shows the live version').toBe('Renamed');
    }
  });

  test('each click gets a new token', checks('Two clicks on the button open two windows with two different tokens.'), async () => {
    await openModule(`/typo3/module/web/layout?id=${HIDDEN}`);
    const first = await openWindow(() => moduleFrame().locator(VIEW).first().click());
    const second = await openWindow(() => moduleFrame().locator(VIEW).first().click());
    expectShownWithToken(second, 'Hidden');
    expect(tokenOf(first), 'token of the first window').toBeTruthy();
    expect(tokenOf(second), 'token of the second window').not.toBe(tokenOf(first));
  });

  test('"View webpage" of a hidden page on the host of the backend uses the cookie', checks('A hidden page on the host of the backend opens without a token: the cookie of the backend session is enough.'), async () => {
    await openModule(`/typo3/module/web/layout?id=${HIDDEN_ON_BACKEND_HOST}`);
    const shown = await openWindow(() => moduleFrame().locator(VIEW).first().click());
    if (live) {
      expect(shown.address).toBe(`${env.backend}/mini/pages/hidden`);
    } else {
      expectWorkspacePreview(shown);
    }
    expect(shown.page.url).not.toContain(`${TOKEN_PARAMETER}=`);
    expect(shown.page.authenticatedBy).toBe('cookie');
    expect(shown.page.heading).toBe('Hidden');
    expect(shown.page.workspace).toBe(workspace);
  });
});

test.describe('List module', about('Buttons and actions of the list module.', 'list-module'), () => {
  test('"View webpage" of a hidden page', checks('The button in the list module opens the hidden page "Content hidden page" with a token.'), async () => {
    await openModule(`/typo3/module/content/records?id=${CONTENT_HIDDEN_PAGE}`);
    expectShownWithToken(await openWindow(() => moduleFrame().locator(VIEW).first().click()), 'Content hidden page');
  });

  test('"View" of a content element on a hidden page', checks('The "View" action of a content element opens its hidden page with a token; live the address ends with the anchor #c<uid> of the element.'), async () => {
    await openModule(`/typo3/module/content/records?id=${CONTENT_HIDDEN_PAGE}`);
    const row = moduleFrame().locator('tr[data-table="tt_content"]', { hasText: 'Element visible' }).first();
    const uid = await row.getAttribute('data-uid');
    const view = row.locator('[data-dispatch-action="TYPO3.WindowManager.localOpen"]');
    // The action is in the menu of the row
    if (!(await view.isVisible())) await row.locator('.dropdown-toggle').first().click();
    const shown = await openWindow(() => view.click());
    expectShownWithToken(shown, 'Content hidden page');
    // The workspace preview gets only the page id (preview-control?id=…), so it has no anchor
    if (live) {
      expect(new URL(shown.page.url).hash, 'anchor of the element').toBe(`#c${uid}`);
    }
  });

  test('context menu "Show" of a content element on a hidden page', checks('"Show" in the context menu of a content element opens its hidden page with a token.', 'context-menu'), async () => {
    await openModule(`/typo3/module/content/records?id=${CONTENT_HIDDEN_PAGE}`);
    const row = moduleFrame().locator('tr[data-table="tt_content"]', { hasText: 'Element visible' }).first();
    await row.locator('[data-contextmenu-trigger]').click();
    const show = backend.page.getByRole('menuitem', { name: 'Show', exact: true });
    expectShownWithToken(await openWindow(() => show.click()), 'Content hidden page');
  });
});

test.describe('Page tree and edit form', about('The context menu of the page tree and the edit form of a page.', 'context-menu'), () => {
  test('context menu "Show" of a hidden page in the page tree', checks('"Show" in the context menu of the page tree opens the hidden page with a token.'), async () => {
    await openModule(`/typo3/module/web/layout?id=${HIDDEN}`);
    await backend.page.locator(`[role="treeitem"][data-id="${HIDDEN}"]`).click({ button: 'right' });
    const show = backend.page.getByRole('menuitem', { name: 'Show', exact: true });
    expectShownWithToken(await openWindow(() => show.click()), 'Hidden');
  });

  test('"View" in the edit form of a hidden page', checks('"View" in the edit form saves the page and opens it with a token. It has a page of its own (21), as the save changes the record.', 'edit-form'), async () => {
    await backend.page.goto(`${env.backend}/typo3/record/edit?edit[pages][${HIDDEN_FOR_THE_EDIT_FORM}]=edit`);
    const view = moduleFrame().locator('.t3js-editform-view');
    await expect(view).toBeVisible();
    expectShownWithToken(await openWindow(() => view.click()), 'Hidden for the edit form');
  });
});
