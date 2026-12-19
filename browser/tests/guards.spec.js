// Attacks on the preview in a real browser. Each test is a guard of the chain; a failing test means the guard did not
// work. The functional tests of the core check the token itself, its address, its headers and the read-only user.
// The user is editor, who may see the hidden pages of the mini site. "End of the session" waits until a token
// has expired, about 65 seconds.
import { about, checks, expect, logIn, test } from '../support/fixtures.js';
import { NOT_AVAILABLE, OUT_OF_SCOPE, deniedMessages, expectDenied, expectDeniedInFrame } from '../support/denial.js';
import * as env from '../support/env.js';
import {
  TOKEN_PARAMETER, allowLocalAddresses, askForToken, openPreviewModule, poll, previewFrame, readFromFrames, requestToken, sleep, statusOf,
  tokenRoute, withTimeLimit,
} from '../support/preview.js';
import { HIDDEN_PAGE, hidden, noRedirect, validToken } from '../support/visitor.js';
import { VIEW, readShownPage } from '../support/windows.js';

const NO_ACCESS_PAGE = 9257; // "Hidden without access for editor"
const TOKEN_ROOT = 9200; // the site on its own host, previewed with a token
const EVIL = 'https://evil.example';

const noAccess = `${env.site}/mini/interaction/hidden-without-access-for-editor`;
const tokenRequest = { address: hidden, origin: env.site, pageId: HIDDEN_PAGE };

/** Opens the preview module for the hidden page and waits until its frame shows the page. */
async function openHiddenPage(page) {
  await openPreviewModule(page, HIDDEN_PAGE);
  const frame = await poll(async () => {
    const candidate = page.frames().find((f) => f.url().startsWith(`${env.site}/mini`));
    const loaded = candidate && await candidate.evaluate(() => !!document.querySelector('#ws')).catch(() => false);
    return loaded ? candidate : null;
  });
  expect(frame, 'the preview module shows the hidden page').toBeTruthy();
  await page.waitForTimeout(500);
  return frame;
}

/** The address of the logout of an open backend page. */
async function logoutLink(page) {
  // The first answer of the backend may be a page that only loads itself again
  const link = await poll(() => page.evaluate(() => {
    const element = document.querySelector('a[href*="/logout"],form[action*="/logout"]');
    return element ? (element.href || element.action) : null;
  }).catch(() => null));
  expect(link, 'logout link').toBeTruthy();
  return link;
}

test.describe('Rights of the editor', about('A backend user without any workspace cannot open the preview.', 'token-route'), () => {
  // Such a user cannot open the preview module or the workspace preview, so the message of PreviewTokenIssuer for this
  // case never shows there. The AJAX route is the only way left.
  test('user without any workspace: neither the module nor a token', checks('no-workspace-editor has the right to the page, but to no workspace. The backend leads them from the preview module to another module, and the AJAX route answers 403 without an address.'), async ({ browser }) => {
    const session = await logIn(browser, 'no-workspace-editor', null);
    try {
      await openPreviewModule(session.page, HIDDEN_PAGE);
      await session.page.waitForTimeout(2000);
      expect(new URL(session.page.url()).pathname, 'module that the backend shows').not.toContain('page-preview');
      expect(previewFrame(session.page), 'preview frame').toBeUndefined();
      expect(await requestToken(session.page, tokenRequest)).toEqual({ status: 403, address: null });
    } finally {
      await session.context.close();
    }
  });
});

test.describe('The token route', about('The AJAX route of the backend that issues the tokens, requested in other ways than by the backend window.', 'token-route'), () => {
  test('AJAX route without a login', checks('The token route without a backend session answers with a redirect or an error, without a token.'), async ({ editor, visitor }) => {
    const response = await visitor.request.post(await tokenRoute(editor.page), { form: tokenRequest, ...noRedirect });
    expect(response.status()).toBeGreaterThanOrEqual(300);
    expect(await response.text()).not.toContain(TOKEN_PARAMETER);
  });

  test('AJAX route with a wrong route token (CSRF)', checks('The token route with a wrong route token gives no token.'), async ({ editor }) => {
    const route = (await tokenRoute(editor.page)).replace(/token=[0-9a-f]+/, 'token=0000');
    const response = await editor.context.request.post(route, { form: tokenRequest, ...noRedirect });
    expect(await response.text()).not.toContain(TOKEN_PARAMETER);
  });

  test('AJAX route via GET', checks('The token route via GET gives no token.'), async ({ editor }) => {
    const response = await editor.context.request.get(await tokenRoute(editor.page), noRedirect);
    expect(await response.text()).not.toContain(TOKEN_PARAMETER);
  });
});

test.describe('Messages between the windows', about('The preview page asks the backend window for tokens with postMessage. Only the preview frame, for its own origin, gets one.', 'preview-module'), () => {
  test.beforeAll(async ({ editor }) => {
    await editor.context.route(`${EVIL}/**`, (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>evil</title><body>evil</body>',
    }));
  });

  test('page asks for its own origin: token (control)', checks('The hidden page in the preview module asks for a token for its own address and gets one: the messages work.'), async ({ editor }) => {
    const frame = await openHiddenPage(editor.page);
    expect(await askForToken(frame, hidden)).toMatch(/^TOKEN/);
  });

  for (const [name, address] of [['a foreign website', `${EVIL}/`], ['the host of the backend', `${env.backend}/typo3/logout`]]) {
    test(`page asks for ${name}`, checks(`The page in the preview frame asks for a token for ${name} (${address}): no token.`), async ({ editor }) => {
      const frame = await openHiddenPage(editor.page);
      expect(await askForToken(frame, address)).not.toMatch(/^TOKEN/);
    });
  }

  test('nested frame asks the backend', checks('A frame inside the preview page posts a token request to the backend window: no answer.'), async ({ editor }) => {
    const frame = await openHiddenPage(editor.page);
    const answer = await frame.evaluate((address) => new Promise((resolve) => {
      const inner = document.createElement('iframe');
      inner.src = 'about:blank';
      document.body.append(inner);
      const script = inner.contentDocument.createElement('script');
      script.textContent = `
        const request = { type: 'typo3:preview:token-request', id: 4711, address: ${JSON.stringify(address)} };
        addEventListener('message', (event) => { if (event.data?.id === 4711) parent.nestedAnswer = event.data.address; });
        parent.parent.postMessage(request, '*');
        top.postMessage(request, '*');`;
      inner.contentDocument.body.append(script);
      setTimeout(() => resolve(window.nestedAnswer ?? 'no answer'), 3000);
    }), hidden);
    expect(answer).toBe('no answer');
  });

  test('sandboxed frame asks the backend', checks('A sandboxed frame (origin "null") inside the preview page asks the backend window: no answer.'), async ({ editor }) => {
    const frame = await openHiddenPage(editor.page);
    const answer = await frame.evaluate((address) => new Promise((resolve) => {
      addEventListener('message', (event) => {
        if (event.data?.sandboxAnswer) resolve(event.data.sandboxAnswer);
      });
      const inner = document.createElement('iframe');
      inner.sandbox = 'allow-scripts';
      inner.srcdoc = `<script>
        addEventListener('message', (event) => parent.postMessage({ sandboxAnswer: 'got ' + event.data.address }, '*'));
        parent.parent.postMessage({ type: 'typo3:preview:token-request', id: 1, address: ${JSON.stringify(address)} }, '*');
      <\/script>`;
      document.body.append(inner);
      setTimeout(() => resolve('no answer'), 3000);
    }), hidden);
    expect(answer).toBe('no answer');
  });

  test('foreign website in the preview frame gets no token', checks('The preview frame goes to a foreign website. Either the policy of the backend blocks it, or the website asks the backend window and gets no token.'), async ({ editor }) => {
    const frame = await openHiddenPage(editor.page);
    await frame.evaluate((url) => { location.href = url; }, `${EVIL}/`).catch(() => {});
    await editor.page.waitForTimeout(3000);
    const evilFrame = editor.page.frames().find((f) => f.url().startsWith(EVIL));
    // No frame: the policy of the backend blocked the website
    if (evilFrame) {
      expect(await askForToken(evilFrame, hidden).catch(() => 'blocked')).not.toMatch(/^TOKEN/);
    }
  });

  /**
   * The foreign website opens in a new tab of the editor and puts the address into a frame.
   * Returns the status of the address, the text of the frame and whether Chrome refused to frame it.
   */
  async function frameOnForeignWebsite(context, url) {
    await allowLocalAddresses(context, EVIL);
    const tab = await context.newPage();
    try {
      const messages = [];
      tab.on('console', (message) => messages.push(message.text()));
      await tab.goto(`${EVIL}/`);
      const status = tab.waitForResponse((response) => response.url().startsWith(url.split('?')[0]), { timeout: 6000 })
        .then((response) => response.status(), () => 'no answer');
      await tab.evaluate((address) => {
        const frame = document.createElement('iframe');
        frame.src = address;
        document.body.append(frame);
      }, url);
      const answer = await status;
      await tab.waitForTimeout(1200);
      const texts = await Promise.all(tab.frames().slice(1).map(
        (frame) => withTimeLimit(frame.evaluate(() => document.body.innerText), 1500, 'no text').catch(() => ''),
      ));
      return {
        status: answer,
        text: texts.join(' '),
        refused: messages.some((message) => /frame-ancestors|X-Frame-Options/i.test(message)),
      };
    } finally {
      await tab.close();
    }
  }

  test('foreign website frames a public page (control, has to work)', checks('A foreign website shows a visible page of the site in a frame: this works, so the next test really reaches the site.', 'visitor'), async ({ editor }) => {
    const framed = await frameOnForeignWebsite(editor.context, `${env.site}/mini/pages/visible`);
    expect(framed.text).toContain('Text of Visible');
  });

  test('foreign website frames a fresh token address', checks('A foreign website puts an address with a fresh token into a frame. The site answers 200, but Chrome refuses to show it (frame-ancestors), and the text of the hidden page does not appear.', 'token-route'), async ({ editor }) => {
    const framed = await frameOnForeignWebsite(editor.context, await validToken(editor));
    expect(framed.status).toBe(200);
    expect(framed.text).not.toContain('Text of Hidden');
    expect(framed.refused, 'Chrome refuses to show the frame').toBe(true);
  });
});

test.describe('Link of the "View" button', about('The "View" button of the preview module links to /typo3/preview?url=…&page=…, a backend page that shows the page with a token.', 'view-button'), () => {
  // The address of the button in the preview module, or null
  let viewLink;
  test.beforeAll(async ({ editor }) => {
    await openHiddenPage(editor.page).catch(() => null);
    const href = await editor.page.evaluate(() => {
      const frameDocuments = [...document.querySelectorAll('iframe')].map((frame) => {
        try {
          return frame.contentDocument;
        } catch {
          return null;
        }
      });
      for (const doc of [document, ...frameDocuments].filter(Boolean)) {
        const link = doc.querySelector('[href*="/typo3/preview"]');
        if (link) return link.getAttribute('href');
      }
      return null;
    });
    viewLink = href && new URL(href, env.backend);
  });

  /** Opens the link as the editor, after change() edited its query. */
  async function openLink(editor, change = () => {}) {
    expect(viewLink, 'link of the "View" button').toBeTruthy();
    const url = new URL(viewLink);
    change(url.searchParams);
    const response = await editor.context.request.get(url.href, noRedirect);
    return { status: response.status(), text: await response.text(), headers: response.headers() };
  }

  test('link leads to the preview page', checks('The link of the button goes to /typo3/preview. It has the address, the page and the route token of the backend, and no signature.'), () => {
    expect(viewLink?.pathname).toContain('/typo3/preview');
    expect([...viewLink.searchParams.keys()].sort()).toEqual(['page', 'token', 'url']);
  });

  test('unchanged link (control)', checks('The unchanged link answers 200 with a frame whose address has a token and referrerpolicy="no-referrer".'), async ({ editor }) => {
    const answer = await openLink(editor);
    expect(answer.status).toBe(200);
    expect(answer.text).toContain(TOKEN_PARAMETER);
    expect(answer.text).toContain('referrerpolicy="no-referrer"');
  });

  test('site gets no referrer from the preview page of the backend', checks('Opened in a tab, the page is shown with a token, and the site gets no Referer header.'), async ({ editor }) => {
    expect(viewLink, 'link of the "View" button').toBeTruthy();
    const tab = await editor.context.newPage();
    await tab.goto(viewLink.href);
    const debug = await poll(() => readFromFrames(tab, () => JSON.parse(document.querySelector('#debug').textContent)), 10);
    await tab.close();
    expect(debug?.preview['authenticated by']).toBe('token');
    expect(debug?.request.Referer).toBe('-');
  });

  test('site gets no referrer after a reload of the frame', checks('The page in the frame of the preview page reloads itself. The backend window then loads it with a new token, again without a Referer header.'), async ({ editor }) => {
    expect(viewLink, 'link of the "View" button').toBeTruthy();
    const tab = await editor.context.newPage();
    try {
      await tab.goto(viewLink.href);
      const shown = (oldToken) => poll(() => readFromFrames(tab, () => ({
        token: document.querySelector('#debug') && new URL(location.href).searchParams.get('__t3ct'),
        referrer: JSON.parse(document.querySelector('#debug').textContent).request.Referer,
      })).then((state) => (state?.token && state.token !== oldToken ? state : null)), 10);
      const opened = await shown(null);
      expect(opened, 'the page shows').toBeTruthy();
      await tab.waitForTimeout(500);
      await previewFrame(tab).evaluate(() => location.reload());
      const reloaded = await shown(opened.token);
      expect(reloaded, 'the page shows again with a new token').toBeTruthy();
      expect(reloaded.referrer).toBe('-');
    } finally {
      await tab.close();
    }
  });

  /** Opens the link in a tab of the editor, after change() edited its query, and runs read(tab, response). */
  async function openLinkInTab(editor, change, read) {
    expect(viewLink, 'link of the "View" button').toBeTruthy();
    const url = new URL(viewLink);
    change(url.searchParams);
    const tab = await editor.context.newPage();
    try {
      await read(tab, await tab.goto(url.href));
    } finally {
      await tab.close();
    }
  }

  test('link with the address of a page without access', checks(`The link keeps its allowed page ID and gets the address of the page without access: the preview page opens, and its frame shows "${OUT_OF_SCOPE}" with 403 and nothing of the page.`), async ({ editor }) => {
    await openLinkInTab(editor, (query) => query.set('url', noAccess), async (tab, response) => {
      expect(response.status(), 'the preview page').toBe(200);
      await expectDeniedInFrame(tab, OUT_OF_SCOPE, new URL(noAccess).pathname);
    });
  });

  test('link to another page of the own site', checks('The link gets the address of the hidden page "Content hidden page" of the own site: the page shows with a token.'), async ({ editor }) => {
    await openLinkInTab(editor, (query) => query.set('url', `${env.site}/mini/content/content-hidden-page`), async (tab) => {
      const shown = await readShownPage(tab);
      expect(shown?.page).toMatchObject({ heading: 'Content hidden page', authenticatedBy: 'token' });
    });
  });

  test('link with a wrong route token', checks('The link with a wrong route token gives no token.'), async ({ editor }) => {
    expect((await openLink(editor, (query) => query.set('token', '0'))).text).not.toContain(TOKEN_PARAMETER);
  });
});

// A public page that the user may not show in the backend: either without the right to show it, or outside the web
// mounts. Both have a draft in the workspace. The site shows such a page as to a visitor.
const WITHOUT_RIGHT = { name: 'without the right to show it', path: '/mini/interaction/public-without-access-for-editor', heading: 'Public without access for editor' };
const OUTSIDE_MOUNTS = { name: 'outside the web mounts', path: '/mini/workspace/renamed', heading: 'Renamed' };
const MINI_WORKSPACE = 9200;
const publicPageCases = [
  { user: 'editor', workspace: 0, page: WITHOUT_RIGHT },
  { user: 'workspace-editor', workspace: MINI_WORKSPACE, page: WITHOUT_RIGHT },
  { user: 'mount-editor', workspace: 0, page: OUTSIDE_MOUNTS },
  { user: 'mount-editor', workspace: MINI_WORKSPACE, page: OUTSIDE_MOUNTS },
];

for (const { user, workspace, page: publicPage } of publicPageCases) {
  test.describe(`Public page ${publicPage.name}, ${workspace ? 'workspace' : 'live'}`, about(`${user} previews the hidden page${workspace ? ' in the workspace' : ''} and goes to "${publicPage.heading}", a public page ${publicPage.name}. Every visitor sees it, so the site shows it, but as to a visitor: live, without the backend user.`, 'preview-module'), () => {
    let session;
    test.beforeAll(async ({ browser }) => {
      session = await logIn(browser, user, workspace);
    });
    test.afterAll(async () => {
      await session?.context.close();
    });

    /** Waits until the preview frame shows this. */
    async function expectInFrame(expected) {
      await expect.poll(() => {
        const frame = previewFrame(session.page);
        const read = frame?.evaluate((parameter) => ({
          heading: document.querySelector('h1')?.innerText ?? document.body.innerText.slice(0, 80),
          status: performance.getEntriesByType('navigation')[0]?.responseStatus,
          workspace: document.querySelector('#ws')?.innerText,
          user: document.querySelector('#user')?.innerText,
          hasToken: !!new URL(location.href).searchParams.get(parameter),
        }), TOKEN_PARAMETER);
        return read ? withTimeLimit(read, 1500, 'no state').then((shown) => ({ ...shown, status: statusOf(frame, shown.status) })).catch(() => null) : null;
      }, { timeout: 12_000 }).toEqual({ status: 200, hasToken: true, ...expected });
      // The script of the preview is a module, so it starts after the content
      await session.page.waitForTimeout(500);
    }

    test('a link to the page and a link back into the preview', checks('In the frame, a click in the menu of the hidden page opens the public page as to a visitor. From there, a click opens "Visible" and a script the hidden page, both again with the backend user and in the workspace of the user.'), async () => {
      const inPreview = { workspace: String(workspace), user };
      await openPreviewModule(session.page, HIDDEN_PAGE);
      await expectInFrame({ heading: 'Hidden', ...inPreview });
      await previewFrame(session.page).click(`#main-menu a[href*="${publicPage.path}"]`);
      await expectInFrame({ heading: publicPage.heading, workspace: '0', user: '' });
      await previewFrame(session.page).click('#main-menu a[href*="/mini/pages/visible"]');
      await expectInFrame({ heading: 'Visible', ...inPreview });
      await previewFrame(session.page).evaluate((address) => { location.assign(address); }, hidden);
      await expectInFrame({ heading: 'Hidden', ...inPreview });
    });
  });
}

test.describe('Denied in the workspace preview', about('workspace-editor opens the workspace preview (/typo3/workspace/preview-control) of a hidden page without access: the link of "View webpage" in the page module with another page ID.', 'page-module'), () => {
  test('page without access: message instead of the workspace frame, the live frame stays', checks(`403 with "${OUT_OF_SCOPE}" where the workspace frame would be. The live frame is still there.`), async ({ browser }) => {
    const { context, page } = await logIn(browser, 'workspace-editor', TOKEN_ROOT);
    try {
      await page.goto(`${env.backend}/typo3/module/web/layout?id=${HIDDEN_PAGE}`);
      const view = page.frameLocator('#typo3-contentIframe').locator(VIEW).first();
      const link = new URL(JSON.parse(await view.getAttribute('data-dispatch-args'))[0], env.backend);
      expect(link.pathname, 'link of the button').toBe('/typo3/workspace/preview-control');
      link.searchParams.set('id', String(NO_ACCESS_PAGE));
      const response = await page.goto(link.href);
      expectDenied({ status: response.status(), text: await response.text() }, OUT_OF_SCOPE);
      await expect(page.getByText(OUT_OF_SCOPE)).toBeVisible();
      await expect(page.locator('.t3js-workspace-view-workspace')).toHaveCount(0);
      await expect(page.locator('.t3js-workspace-view-live')).toHaveCount(1);
    } finally {
      await context.close();
    }
  });
});

test.describe('Denied in the preview frame', about('The frame of the preview module shows the hidden page and then goes to an address that the preview does not show.', 'preview-module'), () => {
  test('page without access', checks(`The page in the frame opens the page without access: the site answers 403 with "${OUT_OF_SCOPE}".`), async ({ editor }) => {
    const frame = await openHiddenPage(editor.page);
    await frame.evaluate((address) => { location.assign(address); }, noAccess);
    await expectDeniedInFrame(editor.page, OUT_OF_SCOPE, new URL(noAccess).pathname);
  });

  test('address without a page: the error page of the site', checks('The page in the frame opens an address without a page: this is no denial, the frame shows the normal error page of the site with 404.'), async ({ editor }) => {
    const frame = await openHiddenPage(editor.page);
    const missing = `${env.site}/mini/pages/there-is-no-such-page`;
    const answer = editor.page.waitForResponse((response) => response.url().startsWith(missing), { timeout: 10_000 });
    await frame.evaluate((address) => { location.assign(address); }, missing);
    const response = await answer;
    expect(response.status()).toBe(404);
    expect(deniedMessages(await response.text())).toEqual([]);
  });

  test('link after the logout in another tab', checks(`The editor logs out in another tab while the preview module is open, then clicks a link in the frame: 403 with "${NOT_AVAILABLE}".`), async ({ browser }) => {
    const session = await logIn(browser, 'editor');
    try {
      await openPreviewModule(session.page, TOKEN_ROOT + 52);
      const frame = () => session.page.frames().find((candidate) => candidate.url().startsWith(`${env.site}/mini`));
      await expect.poll(() => frame()?.evaluate(() => document.querySelector('h1')?.innerText).catch(() => null), { timeout: 15_000 })
        .toBe('Navigation hidden page');
      const tab = await session.context.newPage();
      await tab.goto(`${env.backend}/typo3/main`);
      await tab.goto(await logoutLink(tab));
      await tab.close();
      await frame().click('#link');
      await expectDeniedInFrame(session.page, NOT_AVAILABLE, new URL(hidden).pathname);
    } finally {
      await session.context.close();
    }
  });
});

test.describe('End of the session', about('A token ends after 60 seconds. The preview module keeps working after the end of a token.', 'preview-module'), () => {
  // The tests wait for the end of a token, so they run at the same time
  test.describe.configure({ mode: 'parallel' });

  test('preview module open longer than a token lives: a reload and a link get a new token', checks('The preview module shows the hidden navigation page and stays open for 62 seconds. A reload of the frame, whose address has the ended token, shows the page again with a new token; a link to the hidden page then gets another new one.', 'preview-module'), async ({ editor }) => {
    test.setTimeout(120_000);
    const page = editor.page;
    const shown = (heading, oldToken) => poll(() => readFromFrames(page, () => {
      const debug = document.querySelector('#debug');
      if (!debug) return null;
      return {
        heading: document.querySelector('h1')?.innerText,
        authenticatedBy: JSON.parse(debug.textContent).preview['authenticated by'],
        token: new URL(location.href).searchParams.get('__t3ct'),
      };
    }).then((state) => (state?.heading === heading && state.authenticatedBy === 'token' && state.token !== oldToken ? state : null)), 10);

    await openPreviewModule(page, TOKEN_ROOT + 52);
    const opened = await shown('Navigation hidden page', null);
    expect(opened, 'the module shows the navigation page with a token').toBeTruthy();
    await sleep(62_000);

    const frame = () => page.frames().find((candidate) => candidate.url().startsWith(`${env.site}/mini`));
    // The address in the frame still has the first token, which has ended
    await frame().evaluate(() => location.reload());
    const reloaded = await shown('Navigation hidden page', opened.token);
    expect(reloaded, 'a reload after the end of the token shows the page with a new token').toBeTruthy();

    await frame().click('#link');
    const linked = await shown('Hidden', reloaded.token);
    expect(linked, 'a link shows the hidden page with a new token').toBeTruthy();
  });

  test('the limit of 20 tokens in a minute ends', checks('The page in the frame asks for 20 tokens and gets no 21st. A minute after the first one it gets a token again.', 'preview-module'), async ({ editor }) => {
    test.setTimeout(120_000);
    const frame = await openHiddenPage(editor.page);
    const started = Date.now();
    for (let number = 1; number <= 20; number++) {
      expect(await askForToken(frame, hidden), `request ${number}`).toMatch(/^TOKEN/);
    }
    expect(await askForToken(frame, hidden), 'request 21').toBe('no token');
    await sleep(50_000 - (Date.now() - started));
    expect(await askForToken(frame, hidden), 'after 50 seconds').toBe('no token');
    await sleep(62_000 - (Date.now() - started));
    expect(await askForToken(frame, hidden), 'after 62 seconds').toMatch(/^TOKEN/);
  });
});
