// Another website of the installation, which the editor may not see, and a preview that an extension sends to a host
// that is no website of the installation.
import { NOT_AVAILABLE, OUT_OF_SCOPE, expectDenied, expectDeniedBySite } from '../support/denial.js';
import * as env from '../support/env.js';
import { about, checks, expect, logIn, test } from '../support/fixtures.js';
import { TOKEN_PARAMETER, openPreviewModule, previewPageLink, requestToken } from '../support/preview.js';
import { HIDDEN_PAGE, IN_FRAME, hidden, noRedirect, tokenFromPreviewPage, validToken, visit } from '../support/visitor.js';

const OTHER_HIDDEN_PAGE = 9402;
const otherHidden = `${env.otherSite}/mini/hidden-page-of-the-other-site`;
const redirectToOtherSite = `${env.site}/mini/redirect-to-other-site`;

test.describe('Page of another website', about('The installation has another website on its own host. editor has no page of it in the web mounts, admin may see it. Its hidden page is never shown to the editor.', 'token-route'), () => {
  let admin;
  test.beforeAll(async ({ browser }) => {
    admin = await logIn(browser, 'admin');
  });
  test.afterAll(() => admin?.context.close());

  test('administrator: token for the hidden page (control)', checks('The AJAX route gives admin a token for the hidden page of the other website, and a visitor gets the page with it.'), async ({ visitor }) => {
    const { address } = await requestToken(admin.page, { address: otherHidden, origin: env.otherSite, pageId: OTHER_HIDDEN_PAGE });
    expect(address).toContain(`${TOKEN_PARAMETER}=`);
    const answer = await visit(visitor, address);
    expect(answer.status).toBe(200);
    expect(answer.text).toContain('Text of Hidden page of the other site');
  });

  test('token for an own page, address of the other website', checks('The AJAX route gives the editor no address with a token. The frame then opens the address without one, and the website answers 404 as to each visitor.'), async ({ editor, visitor }) => {
    expect(await requestToken(editor.page, { address: otherHidden, origin: env.site, pageId: HIDDEN_PAGE })).toEqual({ status: 200, address: null });
    expect((await visit(visitor, otherHidden)).status).toBe(404);
  });

  test('token for the page of the other website', checks('The AJAX route answers 403 for the page ID of the other website, and for a request in the name of the other website.'), async ({ editor }) => {
    expect(await requestToken(editor.page, { address: otherHidden, origin: env.site, pageId: OTHER_HIDDEN_PAGE })).toEqual({ status: 403, address: null });
    expect(await requestToken(editor.page, { address: hidden, origin: env.otherSite, pageId: HIDDEN_PAGE })).toEqual({ status: 403, address: null });
  });

  test('link of the "View" button with the address of the other website', checks(`The preview page of the backend answers 403 with "${OUT_OF_SCOPE}".`, 'view-button'), async ({ editor }) => {
    const link = new URL(await previewPageLink(editor, HIDDEN_PAGE));
    link.searchParams.set('url', otherHidden);
    const response = await editor.context.request.get(link.href, noRedirect);
    expectDenied({ status: response.status(), text: await response.text() }, OUT_OF_SCOPE);
  });

  test('token of an own page on the other website', checks('The query with a token for an own hidden page gets 403 on the address of the other website.', 'view-button'), async ({ editor, visitor }) => {
    expectDeniedBySite(await visit(visitor, otherHidden + new URL(await validToken(editor)).search), NOT_AVAILABLE);
  });

  for (const [user, allowed] of [['admin', true], ['editor', false]]) {
    test(`redirect to the other website: ${user}`, checks(`A redirect record of the site leads to the hidden page of the other website. ${allowed ? 'admin may see it, so the redirect gets a new token and the page shows.' : 'editor may not see it, so the redirect stays as it is, without a token.'}`, 'view-button'), async ({ editor, visitor }) => {
      const answer = await visit(visitor, await tokenFromPreviewPage(allowed ? admin : editor, redirectToOtherSite));
      expect(answer.status).toBe(307);
      const target = new URL(answer.headers.location);
      expect(target.origin + target.pathname).toBe(otherHidden);
      expect(target.searchParams.has(TOKEN_PARAMETER)).toBe(allowed);
      if (allowed) {
        expect((await visit(visitor, target.href, IN_FRAME)).text).toContain('Text of Hidden page of the other site');
      }
    });
  }
});

test.describe('Preview on a host that is no website of the installation', about('An event listener (PreviewOnForeignHost) sets the address of the preview of a hidden page to https://decoupled.example/, as for a decoupled frontend. The preview opens it as it is.', 'preview-module'), () => {
  const PAGE = 9222;
  const DECOUPLED = 'https://decoupled.example/preview-of-the-page';

  test('preview module and "View" button: no token', checks('The frame of the module shows the other host, and the "View" button leads directly to it. No request to it has a token.'), async ({ editor }) => {
    const requests = [];
    await editor.context.route('https://decoupled.example/**', async (route) => {
      requests.push(`${route.request().url()} ${(await route.request().allHeaders()).referer ?? ''}`);
      await route.fulfill({ contentType: 'text/html', body: '<h1>Decoupled frontend</h1>' });
    });
    try {
      await openPreviewModule(editor.page, PAGE);
      await expect.poll(() => editor.page.frames().map((frame) => frame.url())).toContain(DECOUPLED);
      const button = editor.page.frameLocator('#typo3-contentIframe').locator('.module-docheader [data-dispatch-action="TYPO3.WindowManager.localOpen"]').first();
      expect(await button.getAttribute('href')).toBe(DECOUPLED);
      expect(requests.length).toBeGreaterThan(0);
      expect(requests.filter((request) => request.includes(TOKEN_PARAMETER))).toEqual([]);
    } finally {
      await editor.context.unroute('https://decoupled.example/**');
    }
  });
});
