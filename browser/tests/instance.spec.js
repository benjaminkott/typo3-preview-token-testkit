// What changes in the installation between the token and its use, and an installation without the table for the
// tokens. The settings count for single requests and the changed user is used by nobody else, so the other tests can
// run at the same time.
import { createHash } from 'node:crypto';
import { NOT_AVAILABLE, OUT_OF_SCOPE, expectDeniedBySite } from '../support/denial.js';
import * as env from '../support/env.js';
import { about, checks, expect, logIn, test } from '../support/fixtures.js';
import { requestSettings, sql, useSettings } from '../support/instance.js';
import { TOKEN_PARAMETER, openPreviewModule, previewPageLink, requestToken } from '../support/preview.js';
import { expectShown } from '../support/shown.js';
import { HIDDEN_PAGE, IN_FRAME, hidden, noRedirect, showsHiddenPage, validToken, visit } from '../support/visitor.js';

const LOCKED_EDITOR = 9205;
const withSettings = (...names) => ({ ...IN_FRAME, Cookie: requestSettings(...names) });

test.describe('Backend locked after the token was issued', about('The backend issues a token for the hidden page. Before it is used, the backend gets locked, as for maintenance.', 'view-button'), () => {
  let admin;
  test.beforeAll(async ({ browser }) => {
    admin = await logIn(browser, 'admin');
  });
  test.afterAll(() => admin?.context.close());

  test('adminOnly = 1: only administrators', checks('With BE/adminOnly = 1, the token of the editor gets 403 and the token of the administrator still shows the page.'), async ({ editor, visitor }) => {
    expect(showsHiddenPage(await visit(visitor, await validToken(editor))), 'without the lock (control)').toBe(true);
    expectDeniedBySite(await visit(visitor, await validToken(editor), withSettings('admin-only')), NOT_AVAILABLE);
    expect(showsHiddenPage(await visit(visitor, await validToken(admin), withSettings('admin-only')))).toBe(true);
  });

  test('adminOnly = -1: nobody', checks('With BE/adminOnly = -1, also the token of the administrator gets 403.'), async ({ visitor }) => {
    expectDeniedBySite(await visit(visitor, await validToken(admin), withSettings('nobody')), NOT_AVAILABLE);
  });

  test('IPmaskList: the address of the visitor is not in the list', checks('With BE/IPmaskList = 192.0.2.1, the token gets 403, also that of the administrator.'), async ({ editor, visitor }) => {
    expectDeniedBySite(await visit(visitor, await validToken(editor), withSettings('other-ip')), NOT_AVAILABLE);
    expectDeniedBySite(await visit(visitor, await validToken(admin), withSettings('other-ip')), NOT_AVAILABLE);
  });
});

test.describe('User changed after the token was issued', about('The backend issues two tokens to locked-editor, who may see the hidden page. The first one shows it. Then an administrator changes the user, and the second one is used.', 'view-button'), () => {
  const changes = [
    ['disabled', 'disable = 1', 'disable = 0', NOT_AVAILABLE],
    ['expired', 'endtime = 1', 'endtime = 0', NOT_AVAILABLE],
    ['deleted', 'deleted = 1', 'deleted = 0', NOT_AVAILABLE],
    ['without its group, so without a page', "usergroup = ''", "usergroup = '9200'", OUT_OF_SCOPE],
  ];
  for (const [name, change, restore, message] of changes) {
    test(`user ${name}`, checks(`The second token gets 403 with "${message}". After the change is undone, a new token shows the page again.`), async ({ browser, visitor }) => {
      const session = await logIn(browser, 'locked-editor');
      const update = (fields) => sql(`UPDATE be_users SET ${fields} WHERE uid = ${LOCKED_EDITOR}`);
      try {
        const before = await validToken(session);
        const after = await validToken(session);
        expect(showsHiddenPage(await visit(visitor, before)), 'before the change (control)').toBe(true);
        await update(change);
        try {
          expectDeniedBySite(await visit(visitor, after), message);
        } finally {
          await update(restore);
        }
      } finally {
        await session.context.close();
      }
      const again = await logIn(browser, 'locked-editor');
      try {
        expect(showsHiddenPage(await visit(visitor, await validToken(again))), 'after the change is undone').toBe(true);
      } finally {
        await again.context.close();
      }
    });
  }
});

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

  test('"View" button', checks('The preview page of the backend redirects (303) to the address of the site without a token.', 'view-button'), async () => {
    const link = await previewPageLink(session, HIDDEN_PAGE);
    expect(link, 'link of the "View" button').toBeTruthy();
    const answer = await session.context.request.get(link, noRedirect);
    expect(answer.status()).toBe(303);
    expect(answer.headers().location).toBe(hidden);
  });

  test('token route', checks('The AJAX route answers 200 without an address, so the frame opens the next page without a token.', 'token-route'), async () => {
    expect(await requestToken(session.page, { address: hidden, origin: env.site, pageId: HIDDEN_PAGE })).toEqual({ status: 200, address: null });
  });

  test('a token at the site', checks(`A valid token gets 403 with "${NOT_AVAILABLE}", not an error 500.`, 'view-button'), async ({ editor, visitor }) => {
    expectDeniedBySite(await visit(visitor, await validToken(editor), withSettings('no-token-table')), NOT_AVAILABLE);
  });
});

test.describe('Tokens in the database', about('What somebody who can read the table sys_preview_token learns from it.', 'view-button'), () => {
  test('neither the token nor the session in plain text', checks('While a token is unused, its row contains neither the token, nor the cookie or the identifier of the backend session, nor the address. The hash is keyed, and it is no token itself.'), async ({ editor, visitor }) => {
    const hashes = async () => (await sql('SELECT token_hash FROM sys_preview_token')).flat();
    const before = new Set(await hashes());
    const token = new URL(await validToken(editor)).searchParams.get(TOKEN_PARAMETER);
    const added = (await hashes()).filter((hash) => !before.has(hash));
    expect(added.length, 'new rows').toBeGreaterThan(0);

    const cookie = (await editor.context.cookies(env.backend)).find(({ name }) => name === env.backendCookie.name)?.value;
    expect(cookie, 'cookie of the backend session').toBeTruthy();
    // The cookie is a signed JWT with the identifier of the session
    const { identifier } = JSON.parse(Buffer.from(cookie.split('.')[1], 'base64url').toString());
    expect(identifier, 'identifier of the session').toBeTruthy();

    const table = (await sql('SELECT * FROM sys_preview_token')).flat().join('\n');
    for (const [name, secret] of Object.entries({ token, cookie, identifier, address: '/mini/pages/hidden', origin: env.backend })) {
      expect(table.includes(secret), `the table contains the ${name}`).toBe(false);
      expect(table.includes(Buffer.from(secret).toString('base64').replace(/=+$/, '')), `the table contains the ${name} in base64`).toBe(false);
    }
    expect(added, 'a hash without a key').not.toContain(createHash('sha256').update(token).digest('hex'));
    for (const hash of added) {
      expectDeniedBySite(await visit(visitor, `${hidden}?${TOKEN_PARAMETER}=${hash}`), NOT_AVAILABLE, 'the hash as a token');
    }
  });
});
