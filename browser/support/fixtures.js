// Fixtures of the tests: logged-in backend users in a given workspace and a visitor without login.
import { test as base, expect } from '@playwright/test';
import * as env from './env.js';

// browser.newContext() does not take the options of playwright.config.js
export const contextOptions = { ignoreHTTPSErrors: true, viewport: { width: 1500, height: 1300 } };

/**
 * Logs in to the backend in a new browser context and switches to the workspace, as the workspace
 * selector of the backend does. The choice is stored with the user. Returns { context, page }.
 */
export async function logIn(browser, user, workspace = 0) {
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  await page.goto(`${env.backend}/typo3/`);
  await page.fill('#t3-username', user);
  await page.fill('#t3-password', env.password);
  await page.click('#t3-login-submit');
  await page.waitForURL(/typo3\/(main|module)/, { timeout: 15_000 });

  const switched = await page.evaluate(async (workspaceId) => {
    const response = await fetch(TYPO3.settings.ajaxUrls.workspace_switch, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ workspaceId: String(workspaceId), pageId: '0' }),
    });
    return response.ok ? (await response.json()).workspaceId : `HTTP ${response.status}`;
  }, workspace);
  if (switched !== workspace) {
    throw new Error(`${user} cannot switch to workspace ${workspace}: ${switched}`);
  }
  // The backend loads its settings and modules again, now for the workspace
  await page.reload();
  await page.waitForTimeout(1500);
  return { context, page };
}

export const test = base.extend({
  // Set per project in playwright.config.js
  miniUser: ['admin', { option: true, scope: 'worker' }],
  miniWorkspace: [0, { option: true, scope: 'worker' }],

  // miniUser in miniWorkspace, logged in once for all tests of a project
  backendUser: [
    async ({ browser, miniUser, miniWorkspace }, use) => {
      const session = await logIn(browser, miniUser, miniWorkspace);
      await use(session);
      await session.context.close();
    },
    { scope: 'worker', timeout: 30_000 },
  ],
  // The user editor in the live workspace, logged in once for all tests of a project
  editor: [
    async ({ browser }, use) => {
      const session = await logIn(browser, 'editor', 0);
      await use(session);
      await session.context.close();
    },
    { scope: 'worker', timeout: 30_000 },
  ],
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
