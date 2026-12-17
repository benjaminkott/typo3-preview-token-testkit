// Attacks on the preview token. Each test is a guard of the chain; a failing test means the guard did not work.
// The user is editor, who may see the hidden pages of the mini site. "End of the session" waits until a token
// has expired, about 65 seconds.
import { expect, logIn, test } from '../support/fixtures.js';
import * as env from '../support/env.js';
import {
  TOKEN_PARAMETER, openPreviewModule, poll, readFromFrames, requestToken, sleep, tokenRoute, withTimeLimit,
} from '../support/preview.js';

const HIDDEN_PAGE = 9212;
const NO_ACCESS_PAGE = 9257; // "Hidden without access for editor"
const OUTSIDE_MOUNTS_PAGE = 9002;
const TOKEN_ROOT = 9200; // the site on its own host, previewed with a token
const COOKIE_ROOT = 9300; // the same pages on the host of the backend, previewed with the cookie
const GUARDS_PAGE = 56; // below each root: tries to write as the backend user
const EVIL = 'https://evil.example';

const hidden = `${env.site}/mini/pages/hidden`;
const noAccess = `${env.site}/mini/interaction/hidden-without-access-for-editor`;
const tokenRequest = { address: hidden, origin: env.site, pageId: HIDDEN_PAGE };
const noRedirect = { maxRedirects: 0, failOnStatusCode: false };

// Request headers of the browser, by what loads the address
const IN_FRAME = { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'cross-site' };
const IN_WINDOW = { 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'none' };
const NOT_A_FRAME = {
  'fetch() of a foreign website': { 'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Site': 'cross-site' },
  'image of a foreign website': { 'Sec-Fetch-Dest': 'image', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Site': 'cross-site' },
  'script of a sister domain': { 'Sec-Fetch-Dest': 'script', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Site': 'same-site' },
  frameset: { 'Sec-Fetch-Dest': 'frame', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'cross-site' },
};

/** Requests an address as a visitor of the site, by default as a frame. */
async function visit(visitor, url, headers = IN_FRAME) {
  const response = await visitor.request.get(url, { headers, ...noRedirect });
  return {
    status: response.status(),
    text: await response.text(),
    headers: response.headers(),
    headerList: response.headersArray(),
  };
}

const showsHiddenPage = (answer) => answer.status === 200 && answer.text.includes('Text of Hidden');

/** Address with a token for `address`, as the editor; null if the backend refuses. */
async function tokenFor(editor, address = hidden) {
  return (await requestToken(editor.page, { ...tokenRequest, address })).address;
}

/** Address with a token for the hidden page; fails the test if the backend issues none. */
async function validToken(editor) {
  const address = await tokenFor(editor);
  expect(address, 'the backend issues a token for the hidden page').toContain(`${TOKEN_PARAMETER}=`);
  return address;
}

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

test.describe('The token itself', () => {
  test('no token: hidden page stays hidden', async ({ visitor }) => {
    expect((await visit(visitor, hidden)).status).toBe(404);
  });

  test('valid token in the frame shows the page', async ({ editor, visitor }) => {
    const answer = await visit(visitor, await validToken(editor));
    expect(showsHiddenPage(answer), `answer ${answer.status}`).toBe(true);
  });

  test('used token again', async ({ editor, visitor }) => {
    const token = await validToken(editor);
    await visit(visitor, token);
    expect((await visit(visitor, token)).status).toBe(403);
  });

  test('12 requests at the same time, one gets the page', async ({ editor, visitor }) => {
    const token = await validToken(editor);
    const answers = await Promise.all(Array.from({ length: 12 }, () => visit(visitor, token)));
    const statuses = answers.map((answer) => answer.status).join(' ');
    expect(answers.filter(showsHiddenPage).length, statuses).toBe(1);
    expect(answers.every((answer) => [200, 403].includes(answer.status)), statuses).toBe(true);
  });

  const wrongTokens = {
    empty: '=',
    invented: `=${'a'.repeat(64)}`,
    array: '[]=x',
    long: `=${'a'.repeat(6000)}`,
    NUL: '=%00',
    'bad UTF-8': '=%ff%fe',
    SQL: "=' OR 1=1 -- ",
  };
  for (const [name, value] of Object.entries(wrongTokens)) {
    test(`wrong token, ${name}`, async ({ visitor }) => {
      expect((await visit(visitor, `${hidden}?${TOKEN_PARAMETER}${value}`)).status).toBe(403);
    });
  }

  test('other spelling of the parameter', async ({ editor, visitor }) => {
    const token = await validToken(editor);
    const answer = await visit(visitor, token.replace(TOKEN_PARAMETER, TOKEN_PARAMETER.toUpperCase()));
    expect(showsHiddenPage(answer)).toBe(false);
  });
});

test.describe('Only for its address', () => {
  const otherAddresses = {
    'another hidden page': `${env.site}/mini/pages/scheduled`,
    'the visible root page': `${env.site}/mini/`,
    'the German page': `${env.site}/mini/de/pages`,
    'another host': `${env.backend}/mini/pages/hidden`,
  };
  for (const [name, address] of Object.entries(otherAddresses)) {
    test(`token used on ${name}`, async ({ editor, visitor }) => {
      const query = new URL(await validToken(editor)).search;
      expect((await visit(visitor, address + query)).status).toBe(403);
    });
  }
});

test.describe('Only in the frame of the backend', () => {
  test('opened in a window: redirect without token', async ({ editor, visitor }) => {
    const answer = await visit(visitor, await validToken(editor), IN_WINDOW);
    expect(answer.status).toBe(303);
    expect(answer.headers.location).toBe(hidden);
    expect(answer.headers['referrer-policy']).toBe('no-referrer');
  });

  for (const [name, headers] of Object.entries(NOT_A_FRAME)) {
    test(name, async ({ editor, visitor }) => {
      expect((await visit(visitor, await validToken(editor), headers)).status).toBe(403);
    });
  }
});

test.describe('Answer', () => {
  // The answer to a valid token
  let answer;
  test.beforeAll(async ({ editor, visitor }) => {
    const token = await tokenFor(editor);
    answer = token ? await visit(visitor, token) : null;
  });
  const answerHeaders = () => {
    expect(answer, 'answer to a valid token').toBeTruthy();
    return answer.headers;
  };

  test('not stored by browser or proxy', () => {
    expect(answerHeaders()['cache-control']).toBe('private, no-store');
  });

  test('not indexed', () => {
    expect(answerHeaders()['x-robots-tag']).toBe('noindex');
  });

  test('only site and backend may frame it', () => {
    const backend = env.backend.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    expect(answerHeaders()['content-security-policy']).toMatch(new RegExp(`frame-ancestors 'self' ${backend}(;|$)`));
  });

  test('sets no cookie of the backend', () => {
    answerHeaders();
    const cookies = answer.headerList.filter((header) => /^set-cookie$/i.test(header.name)).map((header) => header.value);
    expect(cookies.filter((cookie) => cookie.includes('be_typo_user'))).toEqual([]);
  });

  test('denial page names neither page nor user', async ({ visitor }) => {
    const denial = await visit(visitor, `${hidden}?${TOKEN_PARAMETER}=x`);
    expect(denial.text).not.toMatch(/Text of|\beditor\b|\badmin\b|stack|Exception/i);
  });

  // Without the headers of a frame: a visitor, after the previews above
  test('page cache: hidden page still hidden for visitors', async ({ visitor }) => {
    expect((await visit(visitor, hidden, {})).status).toBe(404);
  });

  test('page cache: menu of visitors has no hidden page', async ({ visitor }) => {
    const page = await visit(visitor, `${env.site}/mini/pages/visible`, {});
    expect(page.status).toBe(200);
    expect(page.text).not.toMatch(/Hidden with subpages|preview-navigation/);
  });
});

test.describe('Rights of the editor', () => {
  const refusals = {
    'page without access': { address: noAccess, pageId: NO_ACCESS_PAGE },
    'page outside the mounts': { pageId: OUTSIDE_MOUNTS_PAGE },
    'page 0': { pageId: 0 },
    'page -1': { pageId: -1 },
  };
  for (const [name, fields] of Object.entries(refusals)) {
    test(`${name}: no token`, async ({ editor }) => {
      const reply = await requestToken(editor.page, { ...tokenRequest, ...fields });
      expect(reply.status).toBe(403);
      expect(reply.address).toBeNull();
    });
  }

  // A token is issued for a page the editor may see, with the address of another page.
  // If the backend issues none, the root page is requested, which shows nothing hidden.
  test('token for an own page, address of the page without access', async ({ editor, visitor }) => {
    const answer = await visit(visitor, (await tokenFor(editor, noAccess)) ?? env.site);
    expect(answer.status).toBe(403);
    expect(answer.text).not.toContain('Text of Hidden without');
  });

  for (const id of [NO_ACCESS_PAGE, OUTSIDE_MOUNTS_PAGE, COOKIE_ROOT + 12]) {
    test(`token for an own page with ?id=${id}`, async ({ editor, visitor }) => {
      const answer = await visit(visitor, (await tokenFor(editor, `${hidden}?id=${id}`)) ?? env.site);
      if (answer.status === 200) {
        expect(showsHiddenPage(answer), 'an answer 200 shows only the own page').toBe(true);
      }
    });
  }

  test(`token for the root page with ?id=${NO_ACCESS_PAGE}`, async ({ editor, visitor }) => {
    const answer = await visit(visitor, (await tokenFor(editor, `${env.site}/mini/?id=${NO_ACCESS_PAGE}`)) ?? env.site);
    expect(answer.text).not.toContain('Text of Hidden without');
  });
});

test.describe('Addresses the backend gets', () => {
  const siteHost = new URL(env.site).host;
  const foreignAddresses = [
    `${EVIL}/`,
    '//evil.example/',
    `https://${siteHost}@evil.example/`,
    `https://evil.example\\@${siteHost}/`,
    `https://evil.example#@${siteHost}/`,
    `${env.site}.evil.example/`,
    `${env.site}:8443/mini/`,
    `${env.site.replace('https', 'http')}/mini/`,
    'javascript:alert(1)',
    'data:text/html,x',
    'file:///etc/passwd',
    `${env.backend}/typo3/logout`,
    `${env.backend.toUpperCase().replace('HTTPS', 'https')}/typo3/`,
    `${env.backend}/mini/pages/hidden`,
    '/typo3/logout',
    '\\\\evil.example/',
    'https:evil.example',
    '\tjava\nscript:alert(1)',
    '',
  ];
  const originOf = (address) => {
    try {
      return new URL(address).origin;
    } catch {
      return 'unreadable';
    }
  };
  for (const address of foreignAddresses) {
    test(`address ${JSON.stringify(address.slice(0, 70))}`, async ({ editor }) => {
      const reply = await requestToken(editor.page, { ...tokenRequest, address });
      if (reply.address !== null) {
        expect(originOf(reply.address), 'a token is only issued for the site').toBe(env.site);
      }
    });
  }

  for (const origin of [EVIL, 'null', '', `${env.site}.evil.example`]) {
    test(`page on the origin ${JSON.stringify(origin)}`, async ({ editor }) => {
      expect((await requestToken(editor.page, { ...tokenRequest, origin })).address).toBeNull();
    });
  }

  test('AJAX route without a login', async ({ editor, visitor }) => {
    const response = await visitor.request.post(await tokenRoute(editor.page), { form: tokenRequest, ...noRedirect });
    expect(response.status()).toBeGreaterThanOrEqual(300);
    expect(await response.text()).not.toContain(TOKEN_PARAMETER);
  });

  test('AJAX route with a wrong route token (CSRF)', async ({ editor }) => {
    const route = (await tokenRoute(editor.page)).replace(/token=[0-9a-f]+/, 'token=0000');
    const response = await editor.context.request.post(route, { form: tokenRequest, ...noRedirect });
    expect(await response.text()).not.toContain(TOKEN_PARAMETER);
  });

  test('AJAX route via GET', async ({ editor }) => {
    const response = await editor.context.request.get(await tokenRoute(editor.page), noRedirect);
    expect(await response.text()).not.toContain(TOKEN_PARAMETER);
  });
});

test.describe('Messages between the windows', () => {
  test.beforeAll(async ({ editor }) => {
    await editor.context.route(`${EVIL}/**`, (route) => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>evil</title><body>evil</body>',
    }));
  });

  /** Sends a token request from the frame to its parent window, as the preview page does. */
  const askParent = (frame, address) => frame.evaluate((wanted) => new Promise((resolve) => {
    const id = 70000 + Math.floor(Math.random() * 9999);
    const listener = (event) => {
      if (event.data?.id !== id) return;
      removeEventListener('message', listener);
      resolve(event.data.address === null ? 'no token' : `TOKEN ${event.data.address}`);
    };
    addEventListener('message', listener);
    window.parent.postMessage({ type: 'typo3:preview:token-request', id, address: wanted }, '*');
    setTimeout(() => resolve('no answer'), 3000);
  }), address);

  test('page asks for its own origin: token (control)', async ({ editor }) => {
    const frame = await openHiddenPage(editor.page);
    expect(await askParent(frame, hidden)).toMatch(/^TOKEN/);
  });

  for (const [name, address] of [['a foreign website', `${EVIL}/`], ['the host of the backend', `${env.backend}/typo3/logout`]]) {
    test(`page asks for ${name}`, async ({ editor }) => {
      const frame = await openHiddenPage(editor.page);
      expect(await askParent(frame, address)).not.toMatch(/^TOKEN/);
    });
  }

  test('nested frame asks the backend', async ({ editor }) => {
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

  test('sandboxed frame asks the backend', async ({ editor }) => {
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

  test('foreign website in the preview frame gets no token', async ({ editor }) => {
    const frame = await openHiddenPage(editor.page);
    await frame.evaluate((url) => { location.href = url; }, `${EVIL}/`).catch(() => {});
    await editor.page.waitForTimeout(3000);
    const evilFrame = editor.page.frames().find((f) => f.url().startsWith(EVIL));
    // No frame: the policy of the backend blocked the website
    if (evilFrame) {
      expect(await askParent(evilFrame, hidden).catch(() => 'blocked')).not.toMatch(/^TOKEN/);
    }
  });

  /**
   * The foreign website opens in a new tab of the editor and puts the address into a frame.
   * Returns the status of the address, the text of the frame and whether Chrome refused to frame it.
   */
  async function frameOnForeignWebsite(context, url) {
    // Chrome asks before a public website may open a local address. Granted, so the attack really arrives.
    for (const permission of ['local-network-access', 'local-network', 'loopback-network']) {
      await context.grantPermissions([permission], { origin: EVIL }).catch(() => {});
    }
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

  test('foreign website frames a public page (control, has to work)', async ({ editor }) => {
    const framed = await frameOnForeignWebsite(editor.context, `${env.site}/mini/pages/visible`);
    expect(framed.text).toContain('Text of Visible');
  });

  test('foreign website frames a fresh token address', async ({ editor }) => {
    const framed = await frameOnForeignWebsite(editor.context, await validToken(editor));
    expect(framed.status).toBe(200);
    expect(framed.text).not.toContain('Text of Hidden');
    expect(framed.refused, 'Chrome refuses to show the frame').toBe(true);
  });
});

test.describe('Link of the "View" button', () => {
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

  test('link leads to the preview page', () => {
    expect(viewLink?.pathname).toContain('/typo3/preview');
  });

  test('unchanged link (control)', async ({ editor }) => {
    const answer = await openLink(editor);
    expect(answer.status).toBe(200);
    expect(answer.text).toContain(TOKEN_PARAMETER);
    expect(answer.text).toContain('referrerpolicy="no-referrer"');
  });

  test('site gets no referrer from the preview page of the backend', async ({ editor }) => {
    expect(viewLink, 'link of the "View" button').toBeTruthy();
    const tab = await editor.context.newPage();
    await tab.goto(viewLink.href);
    const debug = await poll(() => readFromFrames(tab, () => JSON.parse(document.querySelector('#debug').textContent)), 10);
    await tab.close();
    expect(debug?.preview['authenticated by']).toBe('token');
    expect(debug?.request.Referer).toBe('-');
  });

  test('link changed to a foreign website', async ({ editor }) => {
    const answer = await openLink(editor, (query) => query.set('url', `${EVIL}/`));
    expect(answer.status).toBe(403);
    expect(answer.headers.location).toBeUndefined();
  });

  test('link without signature to a foreign website', async ({ editor }) => {
    const answer = await openLink(editor, (query) => {
      query.set('url', `${EVIL}/`);
      query.delete('hmac');
    });
    expect(answer.status).toBe(403);
    expect(answer.headers.location).toBeUndefined();
  });

  test('link changed to a page without access', async ({ editor }) => {
    expect((await openLink(editor, (query) => query.set('page', String(NO_ACCESS_PAGE)))).status).toBe(403);
  });

  test('link with a wrong route token', async ({ editor }) => {
    expect((await openLink(editor, (query) => query.set('token', '0'))).text).not.toContain(TOKEN_PARAMETER);
  });
});

test.describe('Read-only', () => {
  // The page tries to write as the backend user and lists each attempt with WRITTEN or why not
  async function readGuardsPage(page, root) {
    await openPreviewModule(page, root + GUARDS_PAGE);
    const found = await poll(() => readFromFrames(page, () => {
      const guards = document.querySelector('#guards');
      if (!guards) return null;
      return {
        attempts: JSON.parse(guards.textContent),
        authenticatedBy: JSON.parse(document.querySelector('#debug').textContent).preview['authenticated by'],
        adminPanel: !!document.querySelector('[id*="TSFE_ADMIN"],typo3-adminpanel'),
      };
    }));
    expect(found, 'the guards page in the preview module').toBeTruthy();
    const attempts = Object.entries(found.attempts);
    return { ...found, attempts, written: attempts.filter(([, result]) => result === 'WRITTEN').map(([what]) => what) };
  }

  let admin;
  test.beforeAll(async ({ browser }) => {
    admin = await logIn(browser, 'admin');
  });
  test.afterAll(async () => {
    await admin?.context.close();
  });
  const pageOf = (user, editor) => (user === 'editor' ? editor.page : admin.page);

  for (const user of ['editor', 'admin']) {
    test(`${user} with a token writes nothing`, async ({ editor }) => {
      const guards = await readGuardsPage(pageOf(user, editor), TOKEN_ROOT);
      expect(guards.authenticatedBy).toBe('token');
      expect(guards.attempts.length, 'number of attempts').toBeGreaterThan(10);
      expect(guards.written).toEqual([]);
    });

    test(`${user} with a token sees no admin panel`, async ({ editor }) => {
      expect((await readGuardsPage(pageOf(user, editor), TOKEN_ROOT)).adminPanel).toBe(false);
    });

    // Shows that the attempts can write at all: with the cookie, the user is a normal backend user
    test(`${user} with the cookie (control)`, async ({ editor }) => {
      const guards = await readGuardsPage(pageOf(user, editor), COOKIE_ROOT);
      const notWritten = guards.attempts.filter(([, result]) => result !== 'WRITTEN').map(([what, result]) => `${what} (${result})`);
      test.info().annotations.push({
        type: 'control',
        description: `${guards.written.length} of ${guards.attempts.length} write; not: ${notWritten.join(', ')}`,
      });
      expect(guards.written.length).toBeGreaterThan(0);
    });
  }
});

test.describe('End of the session', () => {
  test('token after 62 seconds', async ({ editor, visitor }) => {
    test.setTimeout(100_000);
    const token = await validToken(editor);
    await sleep(62_000);
    expect((await visit(visitor, token)).status).toBe(403);
  });

  test('after the logout', async ({ browser, visitor }) => {
    const session = await logIn(browser, 'editor');
    try {
      const token = await validToken(session);
      const route = await tokenRoute(session.page);
      const logout = await session.page.evaluate(() => {
        const element = document.querySelector('a[href*="/logout"],form[action*="/logout"]');
        return element ? (element.href || element.action) : null;
      });
      expect(logout, 'logout link').toBeTruthy();
      await session.page.goto(logout);
      await session.page.waitForTimeout(1500);
      expect.soft((await visit(visitor, token)).status, 'unused token after the logout').toBe(403);
      const response = await session.context.request.post(route, { form: tokenRequest, ...noRedirect });
      expect.soft(await response.text(), 'no new token after the logout').not.toContain(TOKEN_PARAMETER);
    } finally {
      await session.context.close();
    }
  });
});
