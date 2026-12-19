// An installation without the table for the tokens. The setting counts for single requests, so the other tests can run
// at the same time.
import * as env from '../support/env.js';
import { about, checks, expect, logIn, test } from '../support/fixtures.js';
import { useSettings } from '../support/instance.js';
import { openPreviewModule } from '../support/preview.js';
import { expectShown } from '../support/shown.js';
import { HIDDEN_PAGE, hidden } from '../support/visitor.js';

test.describe('Table for the tokens is missing', about('The database has no table sys_preview_token, as after an update before the database compare. The preview opens the site without a token and no request ends with an error 500.', 'preview-module'), () => {
  const VISIBLE_PAGE = 9211;
  let session;
  let failures = [];
  test.beforeAll(async ({ browser }) => {
    session = await logIn(browser, 'editor');
    await useSettings(session.context, [env.backend, env.site], 'no-token-table');
    session.page.on('response', (response) => {
      if (response.status() >= 500) failures.push(`${response.status()} ${response.url()}`);
    });
  });
  test.beforeEach(() => { failures = []; });
  test.afterAll(() => session?.context.close());

  test('preview module: a hidden page', checks('The frame opens the address without a token and shows "Page not found" of the site (404), as before the patches.'), async () => {
    await openPreviewModule(session.page, HIDDEN_PAGE);
    await expectShown(session.page, { path: new URL(hidden).pathname, status: 404, token: null });
    expect(failures).toEqual([]);
  });

  test('preview module: a visible page', checks('The visible page shows as to a visitor.'), async () => {
    await openPreviewModule(session.page, VISIBLE_PAGE);
    await expectShown(session.page, { heading: 'Visible', status: 200, token: null });
    expect(failures).toEqual([]);
  });
});
