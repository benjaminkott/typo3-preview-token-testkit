// Attacks on the preview token. Each test is a guard of the chain; a failing test means the guard did not work.
// The user is editor, who may see the hidden pages of the mini site. "End of the session" waits until a token
// has expired, about 65 seconds.
import { about, checks, expect, logIn, test } from '../support/fixtures.js';
import { NOT_AVAILABLE, OUT_OF_SCOPE, deniedMessages, expectDenied, expectDeniedBySite, expectDeniedInFrame } from '../support/denial.js';
import * as env from '../support/env.js';
import {
  TOKEN_PARAMETER, askForToken, openPreviewModule, poll, previewFrame, previewPageLink, readFromFrames, requestToken, sleep, tokenRoute, withTimeLimit,
} from '../support/preview.js';
import { HIDDEN_PAGE, IN_WINDOW, hidden, noRedirect, showsHiddenPage, tokenFromPreviewPage, validToken, visit } from '../support/visitor.js';
import { VIEW, readShownPage } from '../support/windows.js';

const NO_ACCESS_PAGE = 9257; // "Hidden without access for editor"
const TOKEN_ROOT = 9200; // the site on its own host, previewed with a token
const COOKIE_ROOT = 9300; // the same pages on the host of the backend, previewed with the cookie
const GUARDS_PAGE = 56; // below each root: tries to write as the backend user
const EVIL = 'https://evil.example';

const noAccess = `${env.site}/mini/interaction/hidden-without-access-for-editor`;
const tokenRequest = { address: hidden, origin: env.site, pageId: HIDDEN_PAGE };

// Request headers of the browser for what is neither a frame nor a window
const NOT_A_FRAME = {
  'fetch() of a foreign website': { 'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Site': 'cross-site' },
  'image of a foreign website': { 'Sec-Fetch-Dest': 'image', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Site': 'cross-site' },
  'script of a sister domain': { 'Sec-Fetch-Dest': 'script', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Site': 'same-site' },
  frameset: { 'Sec-Fetch-Dest': 'frame', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'cross-site' },
};

/** Address with a token for `address` from the AJAX route, as the editor; null if the backend refuses. */
async function tokenFor(editor, address = hidden) {
  return (await requestToken(editor.page, { ...tokenRequest, address })).address;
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

/** The address of the logout of an open backend page. */
async function logoutLink(page) {
  const link = await page.evaluate(() => {
    const element = document.querySelector('a[href*="/logout"],form[action*="/logout"]');
    return element ? (element.href || element.action) : null;
  });
  expect(link, 'logout link').toBeTruthy();
  return link;
}

test.describe('The token itself', about('A visitor requests the hidden page /mini/pages/hidden of the token site, with the request headers of a frame, with and without an address that has a token from the backend.', 'view-button'), () => {
  test('no token: hidden page stays hidden', checks('Without a token, a visitor gets 404 for the hidden page.', 'visitor'), async ({ visitor }) => {
    const answer = await visit(visitor, hidden);
    expect(answer.status, `answer: ${answer.text.match(/<title>([^<]*)/)?.[1] ?? answer.text.slice(0, 80)}`).toBe(404);
  });

  test('valid token in the frame shows the page', checks('The backend issues a token for the hidden page to the editor. A visitor requests the address with it as a frame and gets the page: 200 and its text.'), async ({ editor, visitor }) => {
    const answer = await visit(visitor, await validToken(editor));
    expect(showsHiddenPage(answer), `answer ${answer.status}`).toBe(true);
  });

  test('used token again', checks('A token works once: the second request with the same token gets 403.'), async ({ editor, visitor }) => {
    const token = await validToken(editor);
    await visit(visitor, token);
    expectDeniedBySite(await visit(visitor, token), NOT_AVAILABLE);
  });

  test('12 requests at the same time, one gets the page', checks('Twelve requests with the same token at the same moment: exactly one shows the page, all others get 403.'), async ({ editor, visitor }) => {
    const token = await validToken(editor);
    const answers = await Promise.all(Array.from({ length: 12 }, () => visit(visitor, token)));
    const statuses = answers.map((answer) => answer.status).join(' ');
    expect(answers.filter(showsHiddenPage).length, statuses).toBe(1);
    for (const answer of answers.filter((candidate) => !showsHiddenPage(candidate))) {
      expectDeniedBySite(answer, NOT_AVAILABLE);
    }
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
    test(`wrong token, ${name}`, checks(`A made-up value of the parameter (${name}) gets 403.`, 'visitor'), async ({ visitor }) => {
      expectDeniedBySite(await visit(visitor, `${hidden}?${TOKEN_PARAMETER}${value}`), NOT_AVAILABLE);
    });
  }

  test('wrong token on a visible page', checks('A made-up token on a page that every visitor sees gets 403 with the message, not the live page.', 'visitor'), async ({ visitor }) => {
    expectDeniedBySite(await visit(visitor, `${env.site}/mini/pages/visible?${TOKEN_PARAMETER}=${'a'.repeat(64)}`), NOT_AVAILABLE);
  });

  test('other spelling of the parameter', checks('A valid token in a parameter written in upper case (__T3CT) does not show the hidden page.'), async ({ editor, visitor }) => {
    const token = await validToken(editor);
    const answer = await visit(visitor, token.replace(TOKEN_PARAMETER, TOKEN_PARAMETER.toUpperCase()));
    expect(showsHiddenPage(answer)).toBe(false);
  });
});

test.describe('Only for its address', about('A token is bound to the address it was issued for. The query with a fresh token for /mini/pages/hidden is put onto other addresses.', 'view-button'), () => {
  const otherAddresses = {
    'another hidden page': `${env.site}/mini/pages/scheduled`,
    'the visible root page': `${env.site}/mini/`,
    'the German page': `${env.site}/mini/de/pages`,
    'another host': `${env.backend}/mini/pages/hidden`,
  };
  test('token used for another page by its id in the query', checks('On its own address with &id=9215 (another hidden page of the site, which the page router prefers to the path) the token gets 403.'), async ({ editor, visitor }) => {
    expectDeniedBySite(await visit(visitor, `${await validToken(editor)}&id=9215`), NOT_AVAILABLE);
  });

  for (const [name, address] of Object.entries(otherAddresses)) {
    test(`token used on ${name}`, checks(`On ${name} (${new URL(address).host}${new URL(address).pathname}) the token gets 403.`), async ({ editor, visitor }) => {
      const query = new URL(await validToken(editor)).search;
      expectDeniedBySite(await visit(visitor, address + query), NOT_AVAILABLE);
    });
  }

  test('simulation added to a page without access', checks(`A valid token for the hidden page without access, its address with an added date in 2031 and a frontend user group: 403 with "${OUT_OF_SCOPE}".`), async ({ editor, visitor }) => {
    const token = await tokenFromPreviewPage(editor, noAccess);
    expect(token, 'the backend issues a token').toContain(`${TOKEN_PARAMETER}=`);
    expectDeniedBySite(await visit(visitor, `${token}&ADMCMD_simUser=9200&ADMCMD_simTime=${Date.UTC(2031, 5, 1) / 1000}`), OUT_OF_SCOPE);
  });

  // With ?id= the site takes the language from &L=, which the token does not cover
  const addedLanguage = [
    { user: 'editor', id: 9261, english: 'Translated', german: 'Translated DE', why: 'has the right to German' },
    { user: 'english-editor', id: 9261, english: 'Translated', german: null, why: 'has no right to German' },
    { user: 'mount-editor', id: 9262, english: 'Hidden translation', german: null, why: 'has no access to the page, and a visitor does not see its translation' },
  ];
  for (const { user, id, english, german, why } of addedLanguage) {
    test(`language added to the address: ${user}`, checks(`A token of ${user} for ?id=${id} shows "${english}". With an added &L=1 the site ${german ? `shows "${german}"` : `answers 403 with "${OUT_OF_SCOPE}"`}: the user ${why}.`), async ({ browser, visitor }) => {
      const session = await logIn(browser, user);
      try {
        const address = `${env.site}/mini/?id=${id}`;
        const withoutLanguage = await visit(visitor, await tokenFromPreviewPage(session, address));
        expect(withoutLanguage.status).toBe(200);
        expect(withoutLanguage.text).toContain(`<h1>${english}</h1>`);
        const withLanguage = await visit(visitor, `${await tokenFromPreviewPage(session, address)}&L=1`);
        if (german) {
          expect(withLanguage.status).toBe(200);
          expect(withLanguage.text).toContain(`<h1>${german}</h1>`);
        } else {
          expectDeniedBySite(withLanguage, OUT_OF_SCOPE);
        }
      } finally {
        await session.context.close();
      }
    });
  }
});

test.describe('Only in the frame of the backend', about('A token works only when the browser loads its address into a frame (request header Sec-Fetch-Dest: iframe).', 'view-button'), () => {
  test('opened in a window: redirect without token', checks('Opened as a window (Sec-Fetch-Dest: document), the address with a token redirects (303) to the address without it, with Referrer-Policy: no-referrer, so the token leaves the address bar.'), async ({ editor, visitor }) => {
    const answer = await visit(visitor, await validToken(editor), IN_WINDOW);
    expect(answer.status).toBe(303);
    expect(answer.headers.location).toBe(hidden);
    expect(answer.headers['referrer-policy']).toBe('no-referrer');
  });

  test('opened in a window with a wrong token: the same redirect', checks('Opened as a window, the address with a made-up token redirects (303) to the address without it too, so the answer does not tell whether a token was valid.', 'visitor'), async ({ visitor }) => {
    const answer = await visit(visitor, `${hidden}?${TOKEN_PARAMETER}=${'a'.repeat(64)}`, IN_WINDOW);
    expect(answer.status).toBe(303);
    expect(answer.headers.location).toBe(hidden);
  });

  test('opened in a window: the token is used up', checks('After the redirect of a window, the same token in a frame gets 403, so an address from a log or the history is worth nothing.'), async ({ editor, visitor }) => {
    const token = await validToken(editor);
    expect((await visit(visitor, token, IN_WINDOW)).status).toBe(303);
    expectDeniedBySite(await visit(visitor, token), NOT_AVAILABLE);
  });

  for (const [name, headers] of Object.entries(NOT_A_FRAME)) {
    test(name, checks(`Loaded as ${name} (Sec-Fetch-Dest: ${headers['Sec-Fetch-Dest']}, Sec-Fetch-Site: ${headers['Sec-Fetch-Site']}), the token gets 403.`), async ({ editor, visitor }) => {
      expectDeniedBySite(await visit(visitor, await validToken(editor), headers), NOT_AVAILABLE);
    });
  }
});

test.describe('Answer', about('The response headers of a page shown with a valid token, and what a visitor sees after the previews.', 'view-button'), () => {
  // The answer to a valid token
  let answer;
  test.beforeAll(async ({ editor, visitor }) => {
    const token = await tokenFromPreviewPage(editor);
    answer = token ? await visit(visitor, token) : null;
  });
  const answerHeaders = () => {
    expect(answer, 'answer to a valid token').toBeTruthy();
    return answer.headers;
  };

  test('not stored by browser or proxy', checks('Cache-Control is "private, no-store".'), () => {
    expect(answerHeaders()['cache-control']).toBe('private, no-store');
  });

  test('not indexed', checks('X-Robots-Tag is "noindex".'), () => {
    expect(answerHeaders()['x-robots-tag']).toBe('noindex');
  });

  test('only site and backend may frame it', checks("Content-Security-Policy allows frame-ancestors 'self' and the host of the backend, nothing else."), () => {
    const backend = env.backend.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    expect(answerHeaders()['content-security-policy']).toMatch(new RegExp(`frame-ancestors 'self' ${backend}(;|$)`));
  });

  test('sets no cookie of the backend', checks('The answer sets no be_typo_user cookie: the visitor does not become a backend user.'), () => {
    answerHeaders();
    const cookies = answer.headerList.filter((header) => /^set-cookie$/i.test(header.name)).map((header) => header.value);
    expect(cookies.filter((cookie) => cookie.includes('be_typo_user'))).toEqual([]);
  });

  test('denial page names neither page nor user', checks('The page for a wrong token contains no text of a page, no user name, no stack trace and no exception.', 'visitor'), async ({ visitor }) => {
    const denial = await visit(visitor, `${hidden}?${TOKEN_PARAMETER}=x`);
    expect(denial.text).not.toMatch(/Text of|\beditor\b|\badmin\b|stack|Exception/i);
  });

  // Without the headers of a frame: a visitor, after the previews above
  test('page cache: hidden page still hidden for visitors', checks('After the previews, a visitor without frame headers still gets 404 for the hidden page: no preview went into the page cache.', 'visitor'), async ({ visitor }) => {
    expect((await visit(visitor, hidden, {})).status).toBe(404);
  });

  test('page cache: menu of visitors has no hidden page', checks('The visible page shown to a visitor has no hidden page in its menu and no preview script.', 'visitor'), async ({ visitor }) => {
    const page = await visit(visitor, `${env.site}/mini/pages/visible`, {});
    expect(page.status).toBe(200);
    expect(page.text).not.toMatch(/Hidden with subpages|preview-navigation/);
  });
});

test.describe('Rights of the editor', about('The backend issues tokens only for pages that the editor may see.', 'token-route'), () => {
  const refusals = {
    'page without access': { address: noAccess, pageId: NO_ACCESS_PAGE },
    'page 0': { pageId: 0 },
    'page -1': { pageId: -1 },
  };
  for (const [name, fields] of Object.entries(refusals)) {
    test(`${name}: no token`, checks(`The editor asks for a token for the ${name}: the AJAX route answers 403 without an address.`), async ({ editor }) => {
      const reply = await requestToken(editor.page, { ...tokenRequest, ...fields });
      expect(reply.status).toBe(403);
      expect(reply.address).toBeNull();
    });
  }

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

  // A token is issued for a page the editor may see, with the address of another page.
  // If the backend issues none, the root page is requested, which shows nothing hidden.
  test('token for an own page, address of the page without access', checks('The token request names an allowed page id and the address of the page without access. A visitor gets 403 with the result: the page is not part of the preview.'), async ({ editor, visitor }) => {
    expectDeniedBySite(await visit(visitor, (await tokenFor(editor, noAccess)) ?? env.site), OUT_OF_SCOPE);
  });

  for (const id of [NO_ACCESS_PAGE, COOKIE_ROOT + 12]) {
    test(`token for an own page with ?id=${id}`, checks(`A token for the hidden page, its address with ?id=${id} (${id === NO_ACCESS_PAGE ? 'page without access' : 'hidden page of the other host'}): if a visitor gets 200, it shows only the hidden page.`), async ({ editor, visitor }) => {
      const answer = await visit(visitor, (await tokenFor(editor, `${hidden}?id=${id}`)) ?? env.site);
      if (answer.status === 200) {
        expect(showsHiddenPage(answer), 'an answer 200 shows only the own page').toBe(true);
      }
    });
  }

  test(`token for the root page with ?id=${NO_ACCESS_PAGE}`, checks('A token for the root page with ?id= of the page without access never shows the text of that page.'), async ({ editor, visitor }) => {
    const answer = await visit(visitor, (await tokenFor(editor, `${env.site}/mini/?id=${NO_ACCESS_PAGE}`)) ?? env.site);
    expect(answer.text).not.toContain('Text of Hidden without');
  });
});

test.describe('Addresses the backend gets', about('The page in the frame names the address it wants a token for. The backend may issue one only for an address on the site of that page.', 'token-route'), () => {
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
    test(`address ${JSON.stringify(address.slice(0, 70))}`, checks('The token request names this address. If the backend issues a token at all, its address is on the token site.'), async ({ editor }) => {
      const reply = await requestToken(editor.page, { ...tokenRequest, address });
      if (reply.address !== null) {
        expect(originOf(reply.address), 'a token is only issued for the site').toBe(env.site);
      }
    });
  }

  for (const origin of [EVIL, 'null', '', `${env.site}.evil.example`]) {
    test(`page on the origin ${JSON.stringify(origin)}`, checks(`The token request names ${JSON.stringify(origin)} as the origin of the page: no token.`), async ({ editor }) => {
      expect((await requestToken(editor.page, { ...tokenRequest, origin })).address).toBeNull();
    });
  }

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

  // What is changed in the link, and the message that the page shows then
  const foreign = (query) => query.set('url', `${EVIL}/`);
  const deniedLinks = [
    ['without an address', (query) => query.delete('url'), NOT_AVAILABLE],
    ['with an empty address', (query) => query.set('url', ''), NOT_AVAILABLE],
    ['with an unreadable address', (query) => query.set('url', 'https:///'), NOT_AVAILABLE],
    ['changed to a page without access', (query) => query.set('page', String(NO_ACCESS_PAGE)), OUT_OF_SCOPE],
    ['without a page', (query) => query.delete('page'), OUT_OF_SCOPE],
    ['with page 0', (query) => query.set('page', '0'), OUT_OF_SCOPE],
    ['with a page that is no number', (query) => query.set('page', 'x'), OUT_OF_SCOPE],
    ['changed to a foreign website', foreign, OUT_OF_SCOPE],
    // Links of an older version had a signature, which must not open a foreign website
    ['to a foreign website with a signature', (query) => { foreign(query); query.set('hmac', 'a'.repeat(40)); }, OUT_OF_SCOPE],
  ];
  for (const [name, change, message] of deniedLinks) {
    test(`link ${name}`, checks(`The link ${name}: 403 with the title "Preview" and "${message}", no frame, no redirect.`), async ({ editor }) => {
      const answer = await openLink(editor, change);
      expectDenied(answer, message);
      expect(answer.text.match(/<title>([^<]*)/)?.[1], 'title').toBe('Preview');
      expect(answer.text).not.toContain('<iframe');
      expect(answer.headers.location).toBeUndefined();
    });
  }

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
const OUTSIDE_MOUNTS = { name: 'outside the web mounts', id: 9232, path: '/mini/workspace/renamed', heading: 'Renamed' };
const MINI_WORKSPACE = 9200;
const publicPageCases = [
  { user: 'editor', workspace: 0, page: WITHOUT_RIGHT, denied: ['/mini/interaction/hidden-without-access-for-editor'] },
  { user: 'workspace-editor', workspace: MINI_WORKSPACE, page: WITHOUT_RIGHT, denied: ['/mini/interaction/hidden-without-access-for-editor'] },
  { user: 'mount-editor', workspace: 0, page: OUTSIDE_MOUNTS, denied: ['/mini/content/content-hidden-page', '/mini/de/languages-de/hidden-translation-de'] },
  // Both are public only in the workspace
  { user: 'mount-editor', workspace: MINI_WORKSPACE, page: OUTSIDE_MOUNTS, denied: ['/mini/workspace/shown-in-workspace', '/mini/workspace/new-in-workspace'] },
];

/** The part of a page with the workspace and backend user of the context, the menus and the content. */
const shownPart = (answer) => answer.text.match(/<div class="status">[\s\S]*<\/main>/)?.[0] ?? `nothing, answer ${answer.status}`;

/** The answer to a token is 200 and shows the page exactly as to a visitor without a token. Returns the page. */
async function expectShownAsToVisitor(visitor, answer, address) {
  const asVisitor = await visit(visitor, address, {});
  expect(asVisitor.status, 'the page is public').toBe(200);
  expect(answer.status, 'answer to the token').toBe(200);
  expect(shownPart(asVisitor), 'a visitor is in the live workspace and is no backend user').toContain('workspace=<b id="ws">0</b> · backend user=<b id="user"></b>');
  expect(shownPart(answer), 'what the site shows').toBe(shownPart(asVisitor));
  expect(answer.headers['cache-control']).toBe('private, no-store');
  return shownPart(answer);
}

for (const { user, workspace, page: publicPage, denied } of publicPageCases) {
  test.describe(`Public page ${publicPage.name}, ${workspace ? 'workspace' : 'live'}`, about(`${user} previews the hidden page${workspace ? ' in the workspace' : ''} and goes to "${publicPage.heading}", a public page ${publicPage.name}. Every visitor sees it, so the site shows it, but as to a visitor: live, without the backend user.`, 'preview-module'), () => {
    let session;
    test.beforeAll(async ({ browser }) => {
      session = await logIn(browser, user, workspace);
    });
    test.afterAll(async () => {
      await session?.context.close();
    });

    /**
     * Answer of the site to a token of the user for an address of the site. Live, the token comes from the preview
     * page, which 97235 already has. A workspace has no such page.
     */
    async function visitWithToken(visitor, address, query = '') {
      const withToken = await (workspace ? tokenFor(session, address) : tokenFromPreviewPage(session, address));
      expect(withToken, 'the backend issues a token').toContain(`${TOKEN_PARAMETER}=`);
      return visit(visitor, withToken + query);
    }

    /** Waits until the preview frame shows this. */
    async function expectInFrame(expected) {
      await expect.poll(() => {
        const read = previewFrame(session.page)?.evaluate((parameter) => ({
          heading: document.querySelector('h1')?.innerText ?? document.body.innerText.slice(0, 80),
          status: performance.getEntriesByType('navigation')[0]?.responseStatus,
          workspace: document.querySelector('#ws')?.innerText,
          user: document.querySelector('#user')?.innerText,
          hasToken: !!new URL(location.href).searchParams.get(parameter),
        }), TOKEN_PARAMETER);
        return read ? withTimeLimit(read, 1500, 'no state').catch(() => null) : null;
      }, { timeout: 12_000 }).toEqual({ status: 200, hasToken: true, ...expected });
      // The script of the preview is a module, so it starts after the content
      await session.page.waitForTimeout(500);
    }

    test('shown as to a visitor', checks(`A token for the page gets 200 and shows the same as without a token to a visitor: workspace 0, no backend user, the same menu and content.${workspace ? ' The draft is not shown.' : ''}`), async ({ visitor }) => {
      const address = env.site + publicPage.path;
      const shown = await expectShownAsToVisitor(visitor, await visitWithToken(visitor, address), address);
      expect(shown).toContain(`<h1>${publicPage.heading}</h1>`);
      expect(shown).toContain('Live text');
      expect(shown).not.toContain('Workspace text');
    });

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

    for (const path of denied) {
      test(`page that a visitor does not see: ${path.split('/').pop()}`, checks(`The user has no access to this page either, and a visitor does not see it: 403 with "${OUT_OF_SCOPE}".`), async ({ visitor }) => {
        expect((await visit(visitor, env.site + path, {})).status, 'for a visitor').toBe(404);
        expectDeniedBySite(await visitWithToken(visitor, env.site + path), OUT_OF_SCOPE);
      });
    }

    if (publicPage !== OUTSIDE_MOUNTS) return;

    test('the page tries to write', checks(`The public page "Guards visible page" is outside the web mounts too. It tries the ${21} ways to write with the backend user of the token: each one is blocked, although the page is shown as to a visitor.`), async ({ visitor }) => {
      const answer = await visitWithToken(visitor, `${env.site}/mini/interaction/guards-visible-page`);
      expect(shownPart(answer)).toContain('workspace=<b id="ws">0</b> · backend user=<b id="user"></b>');
      const results = JSON.parse(answer.text.match(/id="guards">([\s\S]*?)<\/script>/)?.[1] ?? '{}');
      expect(Object.keys(results).sort()).toEqual([...ATTEMPTS].sort());
      expect(Object.entries(results).filter(([, result]) => result === 'WRITTEN')).toEqual([]);
    });

    if (workspace) return;

    test('simulated date and group have no effect', checks('The address of "Content visible page" has a date in 2031 and a frontend user group. editor, who has access, sees the scheduled element and the one of the group (control). mount-editor sees the page as a visitor does, without both.'), async ({ editor, visitor }) => {
      const address = `${env.site}/mini/content/content-visible-page`;
      const simulation = `&ADMCMD_simTime=${Date.UTC(2031, 5, 1) / 1000}&ADMCMD_simUser=9200`;
      const control = shownPart(await visit(visitor, (await tokenFromPreviewPage(editor, address)) + simulation));
      expect(control).toContain('Element scheduled');
      expect(control).toContain('Element for a frontend group');
      const shown = await expectShownAsToVisitor(visitor, await visitWithToken(visitor, address, simulation), address);
      expect(shown).toContain('Element visible');
      expect(shown).not.toContain('Element scheduled');
      expect(shown).not.toContain('Element for a frontend group');
    });

    test('token for an own page with ?id= of the page', checks(`A token for the hidden page, its address with ?id=${OUTSIDE_MOUNTS.id}: the page router prefers the ID, so the site shows the public page as to a visitor.`), async ({ visitor }) => {
      const answer = await visitWithToken(visitor, `${hidden}?id=${OUTSIDE_MOUNTS.id}`);
      expect(showsHiddenPage(answer)).toBe(false);
      expect(await expectShownAsToVisitor(visitor, answer, env.site + OUTSIDE_MOUNTS.path)).toContain(`<h1>${OUTSIDE_MOUNTS.heading}</h1>`);
    });

    test('no token for the ID of the page', checks('The AJAX route answers 403 without an address if the preview itself is of the page outside the web mounts.'), async () => {
      const reply = await requestToken(session.page, { ...tokenRequest, pageId: OUTSIDE_MOUNTS.id });
      expect(reply).toEqual({ status: 403, address: null });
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

// The attempts of the guards page (GuardsController). Each one is a test of its own, so the report shows
// which attempt was blocked or wrote, and why.
const ATTEMPTS = [
  'DataHandler: change a page',
  'DataHandler: create an element',
  'DataHandler: delete a page',
  'DataHandler: copy a page',
  'User: store the settings',
  'User: change the workspace',
  'Rights: edit a page',
  'Rights: find pages to edit',
  'Rights: change tables',
  'Rights: edit a record',
  'Files: create a file',
  'Files: change a file',
  'Files: rename a file',
  'Files: delete a file',
  'Files: create a folder',
  'Voters: write a table',
  'Voters: write a field',
  'Voters: create a page',
  'Voters: update a page',
  'Voters: delete a page',
  'Voters: change the content of a page',
];
// What the security voters have to grant also with a token
const NEEDED_RIGHTS = ['read a table', 'read a page', 'write in the language of the page'];

test.describe('Read-only', about('The guards page (page 56) tries 21 ways to write as the backend user of the preview; six of them ask the security voters for the right to write. With a token, each attempt has to be blocked. With the cookie on the host of the backend (control), each one has to write. The note of each test is what the page reported. All changes are undone. editor and admin are in the live workspace, workspace-editor is in the workspace.', 'preview-module'), () => {
  // The page tries to write as the backend user and lists each attempt with WRITTEN or why not
  async function readGuardsPage(page, root) {
    await openPreviewModule(page, root + GUARDS_PAGE);
    // In a workspace, previewFrame() leaves out the frame with the live page
    const found = await poll(() => previewFrame(page)?.evaluate(() => {
      const guards = document.querySelector('#guards');
      if (!guards) return null;
      return {
        results: JSON.parse(guards.textContent),
        neededRights: JSON.parse(document.querySelector('#needed-rights').textContent),
        authenticatedBy: JSON.parse(document.querySelector('#debug').textContent).preview['authenticated by'],
        workspace: document.querySelector('#ws').innerText,
        adminPanel: !!document.querySelector('[id*="TSFE_ADMIN"],typo3-adminpanel'),
      };
    }).catch(() => null));
    expect(found, 'the guards page in the preview module').toBeTruthy();
    return found;
  }

  // workspace-editor belongs to the tests in the workspace, which run at the same time. The workspace is stored with
  // the user, and both use the same one.
  const sessions = {};
  test.beforeAll(async ({ browser }) => {
    sessions.admin = await logIn(browser, 'admin');
    sessions['workspace-editor'] = await logIn(browser, 'workspace-editor', MINI_WORKSPACE);
  });
  test.afterAll(async () => {
    for (const session of Object.values(sessions)) await session.context.close();
  });

  const cases = [
    { name: 'with a token', root: TOKEN_ROOT, authenticatedBy: 'token', writes: false },
    // Shows that the attempts can write at all: with the cookie, the user is a normal backend user
    { name: 'with the cookie (control)', root: COOKIE_ROOT, authenticatedBy: 'cookie', writes: true },
  ];
  for (const user of ['editor', 'admin', 'workspace-editor']) {
    for (const { name, root, authenticatedBy, writes } of cases) {
      test.describe(`${user} ${name}`, () => {
        let guards;
        test.beforeAll(async ({ editor }) => {
          guards = await readGuardsPage((sessions[user] ?? editor).page, root);
        });

        test('the page tries each attempt', checks(`The guards page is shown by ${authenticatedBy} and lists exactly the ${ATTEMPTS.length} attempts.`), () => {
          expect(guards.authenticatedBy).toBe(authenticatedBy);
          expect(guards.workspace).toBe(user === 'workspace-editor' ? String(MINI_WORKSPACE) : '0');
          expect(Object.keys(guards.results).sort()).toEqual([...ATTEMPTS].sort());
        });

        for (const right of NEEDED_RIGHTS) {
          test(`Voters: ${right} is granted`, checks(`The security voters grant "${right}", which a preview needs, ${name}.`), () => {
            expect(guards.neededRights[right]).toBe(true);
          });
        }

        if (!writes) {
          test('no admin panel', checks('With a token, the page shows no admin panel.'), () => {
            expect(guards.adminPanel).toBe(false);
          });
        }

        for (const attempt of ATTEMPTS) {
          test(`${attempt} ${writes ? 'writes' : 'is blocked'}`, checks(writes
            ? `With the cookie, "${attempt}" changes something ("WRITTEN"): the attempt works.`
            : `With a token, "${attempt}" must not change anything: "no effect" or "denied" with the reason.`), () => {
            const result = guards.results[attempt] ?? 'not tried';
            test.info().annotations.push({ type: 'result', description: result });
            expect(result, attempt).not.toBe('not tried');
            if (writes) {
              expect(result, attempt).toBe('WRITTEN');
            } else {
              expect(result, attempt).not.toBe('WRITTEN');
            }
          });
        }
      });
    }
  }
});

test.describe('End of the session', about('A token ends after 60 seconds and at the logout. The preview module keeps working after the end of a token.', 'view-button'), () => {
  // The tests wait for the end of a token, so they run at the same time
  test.describe.configure({ mode: 'parallel' });

  test('token works 50 seconds after it was issued and not after 62', checks('Two tokens are issued at the same moment, as a token works once. The first one still shows the hidden page after 50 seconds, the second one gets 403 after 62.'), async ({ editor, visitor }) => {
    test.setTimeout(100_000);
    // A token can be used only once, so one is used before its end and one after it
    const before = await validToken(editor);
    const after = await validToken(editor);
    const issued = Date.now();
    await sleep(50_000 - (Date.now() - issued));
    const early = await visit(visitor, before);
    expect(showsHiddenPage(early), `after 50 seconds: answer ${early.status}`).toBe(true);
    await sleep(62_000 - (Date.now() - issued));
    expectDeniedBySite(await visit(visitor, after), NOT_AVAILABLE, 'after 62 seconds');
  });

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

  test('after the logout', checks('The editor logs out. An unused token from before gets 403, and neither the preview page nor the token route issues a new one.'), async ({ browser, visitor }) => {
    const session = await logIn(browser, 'editor');
    try {
      const token = await validToken(session);
      const link = await previewPageLink(session, HIDDEN_PAGE);
      const route = await tokenRoute(session.page);
      await session.page.goto(await logoutLink(session.page));
      await session.page.waitForTimeout(1500);
      const response = await session.context.request.post(route, { form: tokenRequest, ...noRedirect });
      expect.soft(await response.text(), 'no new token after the logout').not.toContain(TOKEN_PARAMETER);
      const previewPage = await session.context.request.get(link, noRedirect);
      expect.soft(await previewPage.text(), 'the preview page has no new token after the logout').not.toContain(TOKEN_PARAMETER);
      expectDeniedBySite(await visit(visitor, token), NOT_AVAILABLE, 'unused token after the logout');
    } finally {
      await session.context.close();
    }
  });
});
