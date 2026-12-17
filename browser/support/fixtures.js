// Fixtures of the tests: logged-in backend users and a visitor without login.
import { test as base, expect } from '@playwright/test';
import * as env from './env.js';

// browser.newContext() does not take the options of playwright.config.js
export const contextOptions = { ignoreHTTPSErrors: true, viewport: { width: 1500, height: 1300 } };

/** Logs in to the backend in a new browser context. Returns { context, page }. */
export async function logIn(browser, user) {
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  await page.goto(`${env.backend}/typo3/`);
  await page.fill('#t3-username', user);
  await page.fill('#t3-password', env.password);
  await page.click('#t3-login-submit');
  await page.waitForURL(/typo3\/(main|module)/, { timeout: 15_000 });
  // The backend loads its settings and modules after the redirect
  await page.waitForTimeout(1500);
  return { context, page };
}

const loggedIn = (user) => [
  async ({ browser }, use) => {
    const session = await logIn(browser, user);
    await use(session);
    await session.context.close();
  },
  { scope: 'worker', timeout: 30_000 },
];

export const test = base.extend({
  // MINI_USER, logged in once for all tests of a file
  backendUser: loggedIn(env.user),
  // The user editor, logged in once for all tests of a file
  editor: loggedIn('editor'),
  // A browser without login, as a visitor of the site
  visitor: [
    async ({ browser }, use) => {
      const context = await browser.newContext(contextOptions);
      await use(context);
      await context.close();
    },
    { scope: 'worker' },
  ],
});

export { expect };
