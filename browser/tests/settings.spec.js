// The variant of the run (make test VARIANT=…) is really in effect: the tests of a cross-site preview would pass
// without a word if the browser saw both hosts as the same site.
import { about, checks, expect, test } from '../support/fixtures.js';
import * as env from '../support/env.js';
import { openPreviewModule, poll, readFromFrames } from '../support/preview.js';

const HIDDEN_PAGE = 9212;

test.describe(`Variant ${env.variant}`, about('The hosts and the cookie of the backend are those of the variant.', 'preview-module'), () => {
  test(`the frame is ${env.siteOfFrame}`, checks(`The preview module frames the token site ${new URL(env.site).host}. The browser sends Sec-Fetch-Site: ${env.siteOfFrame}, as the debug panel of the page shows.`), async ({ editor }) => {
    await openPreviewModule(editor.page, HIDDEN_PAGE);
    const shown = await poll(() => readFromFrames(editor.page, () => {
      const debug = document.querySelector('#debug');
      return debug && { host: location.host, request: JSON.parse(debug.textContent).request };
    }));
    expect(shown?.host).toBe(new URL(env.site).host);
    expect(shown.request).toMatchObject({ 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': env.siteOfFrame });
  });

  test('cookie of the backend', checks(`The browser stores the session cookie of the backend with ${JSON.stringify(env.backendCookie)}.`), async ({ editor }) => {
    const cookies = (await editor.context.cookies(env.backend)).filter((cookie) => /be_typo_user|kit_backend_session/.test(cookie.name));
    expect(cookies.map(({ name, sameSite, domain }) => ({ name, sameSite, domain }))).toEqual([env.backendCookie]);
  });
});
