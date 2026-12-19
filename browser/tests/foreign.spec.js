// Attacks of a website on an editor who is logged in to the backend: it wants the preview page, a token, or the preview
// in a frame of its own. Two attackers: a website on a foreign domain, and a page on the host of the token site. Whether
// the browser sends the cookie of the backend with the attack depends on the variant (BE/cookieSameSite), and each test
// checks that first, so an attack that does not arrive with the cookie cannot count as blocked by the backend.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { about, checks, expect, logIn, test } from '../support/fixtures.js';
import * as env from '../support/env.js';
import { TOKEN_PARAMETER, allowLocalAddresses, previewPageLink, tokenRoute, withTimeLimit } from '../support/preview.js';

const HIDDEN_PAGE = 9212;
const hidden = `${env.site}/mini/pages/hidden`;
const EVIL = 'https://evil.example';
const TOKEN_IN_ADDRESS = new RegExp(`${TOKEN_PARAMETER}=[^&#]`);

const attackers = [
  { name: 'a foreign website', address: `${EVIL}/`, crossSite: true },
  { name: 'a page of the token site', address: `${env.site}/mini/pages/visible`, crossSite: env.siteOfFrame === 'cross-site' },
];

/** Whether the browser sends the cookie of the backend: `way` is "window" (GET), "frame" or "fetch". */
const cookieArrives = (attacker, way) => !attacker.crossSite
  || env.backendCookie.sameSite === 'None'
  || (env.backendCookie.sameSite === 'Lax' && way === 'window');

let editor;
// With the route token of the editor: worse than a real attack, as the attacker does not know it
let link;
let route;
test.beforeAll(async ({ browser }) => {
  editor = await logIn(browser, 'editor');
  link = await previewPageLink(editor, HIDDEN_PAGE);
  route = await tokenRoute(editor.page);
  await editor.context.route(`${EVIL}/**`, (request) => request.fulfill({ contentType: 'text/html', body: '<!doctype html><title>evil</title><body>evil</body>' }));
  await allowLocalAddresses(editor.context, EVIL);
});
test.afterAll(async () => {
  await editor?.context.close();
});

const withoutRouteToken = (address) => {
  const url = new URL(address);
  url.searchParams.delete('token');
  return url.href;
};

/**
 * Runs attack(tab, address) on the page of the attacker, with `target` as the address. Returns its result, the answer to
 * the first request, whether the server got the cookie of the backend, and how many addresses with a token a window or
 * frame of the editor opened meanwhile. The server writes down the cookies (lib/request-settings.php), because
 * Playwright does not show them for each request: in WebKit not while a route is set, nor for a redirect.
 */
async function attackFrom(attacker, target, attack) {
  const witness = randomBytes(8).toString('hex');
  const witnessFile = join(tmpdir(), `kit-witness-${witness}`);
  const address = new URL(target);
  address.searchParams.set('kit_witness', witness);
  const tab = await editor.context.newPage();
  const requests = [];
  const listener = (request) => requests.push(request);
  try {
    await tab.goto(attacker.address);
    editor.context.on('request', listener);
    const result = await attack(tab, address.href);
    await tab.waitForTimeout(3000);
    const first = requests.find((request) => request.url() === address.href);
    expect(first && existsSync(witnessFile), 'the attack reaches the backend').toBeTruthy();
    const cookies = readFileSync(witnessFile, 'utf8').trim().split('\n').map((line) => line.split(' '));
    const response = await withTimeLimit(first.response(), 5000, 'no response').catch(() => null);
    return {
      result,
      withCookie: cookies.some((names) => names.includes(env.backendCookie.name)),
      status: response?.status(),
      answer: await withTimeLimit(response?.text() ?? Promise.resolve(''), 2000, 'no text').catch(() => ''),
      tokensUsed: requests.map((request) => request.url()).filter((url) => TOKEN_IN_ADDRESS.test(url)).length,
      texts: await Promise.all(editor.context.pages().filter((page) => page !== editor.page).flatMap((page) => page.frames())
        .map((frame) => withTimeLimit(frame.evaluate(() => document.body?.innerText ?? ''), 1500, 'no text').catch(() => ''))),
    };
  } finally {
    editor.context.off('request', listener);
    rmSync(witnessFile, { force: true });
    for (const page of editor.context.pages()) {
      if (page !== editor.page) await page.close();
    }
  }
}

const note = (attack) => test.info().annotations.push({ type: 'result', description: `answer ${attack.status}, cookie of the backend ${attack.withCookie ? 'sent' : 'not sent'}` });

const frameIt = (tab, address) => tab.evaluate((url) => {
  const frame = document.createElement('iframe');
  frame.src = url;
  document.body.append(frame);
}, address);

for (const attacker of attackers) {
  test.describe(`Attack of ${attacker.name}`, about(`${attacker.name} (${new URL(attacker.address).host}) is open in a tab of the editor, who is logged in to the backend. The browser treats it as ${attacker.crossSite ? 'cross-site' : 'same-site'}; the cookie of the backend has SameSite=${env.backendCookie.sameSite}.`, 'token-route'), () => {
    test('opens the preview page in a window', checks('The attacker opens /typo3/preview for the hidden page without the route token, which it does not know: no token, and the hidden page does not show.'), async () => {
      const target = withoutRouteToken(link);
      const attack = await attackFrom(attacker, target, (tab, address) => tab.evaluate((url) => { window.open(url); }, address));
      note(attack);
      expect(attack.withCookie, 'cookie of the backend').toBe(cookieArrives(attacker, 'window'));
      expect(attack.answer).not.toMatch(TOKEN_IN_ADDRESS);
      expect(attack.tokensUsed, 'addresses with a token').toBe(0);
      expect(attack.texts.join(' ')).not.toContain('Text of Hidden');
    });

    test('frames the preview page', checks('The attacker puts the preview page into a frame, even with the route token of the editor: the browser does not show it, so it loads no page with a token.'), async () => {
      const attack = await attackFrom(attacker, link, frameIt);
      note(attack);
      expect(attack.withCookie, 'cookie of the backend').toBe(cookieArrives(attacker, 'frame'));
      expect(attack.tokensUsed, 'addresses with a token').toBe(0);
      expect(attack.texts.join(' ')).not.toContain('Text of Hidden');
    });

    for (const [name, target] of [['without the route token', () => withoutRouteToken(route)], ['with the route token', () => route]]) {
      test(`asks the AJAX route for a token ${name}`, checks(`The attacker sends the token request ${name} with fetch() and the cookies of the editor, once as a normal request and once with mode "no-cors": it cannot read an answer.${name.startsWith('without') ? ' The backend issues no token.' : ''}`), async () => {
        const attack = await attackFrom(attacker, target(), (tab, address) => tab.evaluate(async ([url, fields]) => {
          const read = async (mode) => {
            try {
              const response = await fetch(url, { method: 'POST', mode, credentials: 'include', body: new URLSearchParams(fields) });
              return (await response.text()) || `nothing (${response.type})`;
            } catch (error) {
              return `nothing (${error.name})`;
            }
          };
          return [await read('cors'), await read('no-cors')];
        }, [address, { address: hidden, origin: env.site, pageId: String(HIDDEN_PAGE) }]));
        note(attack);
        expect(attack.withCookie, 'cookie of the backend').toBe(cookieArrives(attacker, 'fetch'));
        for (const text of attack.result) expect(text, 'what the attacker reads').toMatch(/^nothing/);
        if (name.startsWith('without')) expect(attack.answer).not.toMatch(TOKEN_IN_ADDRESS);
      });
    }

    test('asks the window of the preview page for a token', checks('The attacker opens the preview page in a window, with the route token of the editor, and sends it a token request with postMessage: no answer.'), async () => {
      const attack = await attackFrom(attacker, link, (tab, target) => tab.evaluate(([url, address]) => new Promise((resolve) => {
        const preview = window.open(url);
        addEventListener('message', (event) => resolve(`answer ${JSON.stringify(event.data)}`));
        const ask = setInterval(() => preview.postMessage({ type: 'typo3:preview:token-request', id: 4711, address }, '*'), 500);
        setTimeout(() => {
          clearInterval(ask);
          resolve('no answer');
        }, 6000);
      }), [target, hidden]));
      note(attack);
      expect(attack.withCookie, 'cookie of the backend').toBe(cookieArrives(attacker, 'window'));
      expect(attack.result).toBe('no answer');
    });
  });
}
