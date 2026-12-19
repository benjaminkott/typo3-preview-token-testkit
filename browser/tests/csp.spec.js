// The preview on a site with a strict Content Security Policy: scripts need a nonce, without 'unsafe-inline' and
// without a host (Configuration/ContentSecurityPolicies.php of the extension). Only the requests of this file have
// the policy, see support/instance.js.
import { about, checks, expect, logIn, test } from '../support/fixtures.js';
import { backend, site } from '../support/env.js';
import { useSettings } from '../support/instance.js';
import { openPreviewModule, poll, previewFrame, sleep } from '../support/preview.js';
import { expectShown } from '../support/shown.js';

const TARGETS_PAGE = 9285;
// The core marks a preview in the live workspace with <div id="typo3-preview-info" style="position: fixed;…">, see
// displayPreviewInfoMessage() in EXT:frontend/Classes/Http/RequestHandler.php. The chain does not change this. The
// default policy of the core allows style attributes, the one of this test does not, so the browser reports this
// element, also with the cookie (control below). Only this one report is expected.
const isReportOfPreviewNotice = (violation) => violation.startsWith('style-src-attr ') && /typo3-preview-info|position: fixed;top: 15px/.test(violation);

test.describe('Content Security Policy with a nonce', about('The site has a policy that allows only scripts with a nonce. The preview module shows the hidden page "Targets hidden page". The script of the preview has to work, and the browser reports no violation of the policy of the site.', 'preview-module'), () => {
  let session;
  let workspace;
  let violations = [];
  let policies = [];

  const openSession = async (browser, miniUser, miniWorkspace, origins) => {
    const session = await logIn(browser, miniUser, miniWorkspace);
    await useSettings(session.context, origins, 'csp');
    await session.context.exposeBinding('reportViolation', (source, violation) => {
      violations.push(violation);
    });
    await session.context.addInitScript((origin) => {
      // On the window, with the address read later: in a frame of the same origin, Firefox runs this script on the
      // empty first document and keeps the window, but not that document
      window.addEventListener('securitypolicyviolation', (event) => {
        // Not the backend itself, which has its own policy
        if (location.origin !== origin || !location.pathname.startsWith('/mini/')) return;
        window.reportViolation(`${event.violatedDirective} ${event.blockedURI} ${event.target?.id ?? ''} ${event.sample}`);
      });
    }, origins[0]);
    session.page.on('response', (response) => {
      if (response.status() === 200 && response.url().startsWith(`${origins[0]}/mini/`) && response.request().resourceType() === 'document') {
        policies.push(response.headers()['content-security-policy'] ?? 'no policy');
      }
    });
    return session;
  };
  test.beforeAll(async ({ browser, miniUser, miniWorkspace }) => {
    workspace = String(miniWorkspace);
    session = await openSession(browser, miniUser, miniWorkspace, [site]);
  });
  test.afterAll(() => session?.context.close());

  let opened;
  test.beforeEach(async () => {
    violations = [];
    policies = [];
    await openPreviewModule(session.page, TARGETS_PAGE);
    opened = await expectShown(session.page, { heading: 'Targets hidden page', by: 'token', workspace });
  });
  const unexpected = () => violations.filter((violation) => !isReportOfPreviewNotice(violation));
  const expectNoViolation = () => {
    expect(unexpected()).toEqual([]);
    expect(policies.filter((policy) => !/script-src[^;]*'nonce-/.test(policy)), 'answers without the strict policy').toEqual([]);
  };

  test('the policy is strict and the script of the preview runs', checks("script-src has a nonce, but no 'unsafe-inline' and no 'self'. The policy lets the backend frame the page. An inline script without the nonce is blocked and reported (control), and opening the page reports nothing."), async () => {
    expectNoViolation();
    const scriptSource = policies.at(-1).match(/script-src ([^;]*)/)[1];
    expect(scriptSource).not.toMatch(/'unsafe-inline'|'self'|https?:/);
    expect(policies.at(-1)).toContain(`frame-ancestors 'self' ${backend}`);
    const ran = await previewFrame(session.page).evaluate(() => {
      const script = document.createElement('script');
      script.textContent = 'window.withoutNonce = true;';
      document.body.append(script);
      return window.withoutNonce ?? false;
    });
    expect(ran, 'an inline script without the nonce runs').toBe(false);
    expect(await poll(() => unexpected().some((violation) => violation.startsWith('script-src')), 5), 'the browser reports the inline script').toBe(true);
  });

  const ways = {
    'a link': () => previewFrame(session.page).click('#link-hidden'),
    'location.assign()': () => previewFrame(session.page).evaluate(() => { location.assign(document.querySelector('#link-hidden').href); }),
    'a redirect record': () => previewFrame(session.page).click('#redirect-hidden'),
    'a GET form': () => previewFrame(session.page).click('#get-hidden input[type=submit]'),
    'a POST form': () => previewFrame(session.page).click('#post-hidden input[type=submit]'),
  };
  for (const [way, go] of Object.entries(ways)) {
    test(way, checks(`${way[0].toUpperCase()}${way.slice(1)} leads to the page "Hidden", shown with a new token, without a violation of the policy.`), async () => {
      await go();
      await expectShown(session.page, { heading: 'Hidden', by: 'token', workspace }, opened.token);
      expectNoViolation();
    });
  }

  test('a reload, a link and back', checks('The reload and history.back() send a used token, so the site shows its denial page first. Its script works under the policy too: the page shows again with a new token.'), async () => {
    await previewFrame(session.page).evaluate(() => location.reload());
    const reloaded = await expectShown(session.page, { heading: 'Targets hidden page', by: 'token', workspace }, opened.token);
    await previewFrame(session.page).click('#link-hidden');
    const linked = await expectShown(session.page, { heading: 'Hidden', by: 'token', workspace }, reloaded.token);
    await previewFrame(session.page).evaluate(() => history.back());
    await expectShown(session.page, { heading: 'Targets hidden page', by: 'token', workspace }, linked.token);
    await sleep(300);
    expect(unexpected()).toEqual([]);
  });

  test('with the cookie: the style attributes of the core are reported too (control)', checks('The same page on the host of the backend, where the cookie opens the preview and the page has no script of the preview. The browser reports only style attributes that the core itself adds to a preview: the notice "Preview" in the live frame, and buttons in the frame of the workspace.'), async ({ browser, miniUser, miniWorkspace }) => {
    const other = await openSession(browser, miniUser, miniWorkspace, [backend]);
    try {
      violations = [];
      await openPreviewModule(other.page, TARGETS_PAGE + 100);
      await expectShown(other.page, { heading: 'Targets hidden page', by: 'cookie', workspace });
      await sleep(300);
      expect(violations.filter((violation) => !violation.startsWith('style-src-attr '))).toEqual([]);
      expect(violations.some(isReportOfPreviewNotice), `the notice is reported, the browser reports ${JSON.stringify(violations)}`).toBe(true);
    } finally {
      await other.context.close();
    }
  });
});
