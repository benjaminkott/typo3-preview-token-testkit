// Fixtures of the tests: logged-in backend users in a given workspace and a visitor without login.
import { mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base, expect } from '@playwright/test';
import * as env from './env.js';
import { recordStatus } from './preview.js';
import { WAYS } from './ways.js';

/** Annotations of a test or describe block, with the way through the backend (ways.js) if one is given. */
function details(type, description, way) {
  if (way && !(way in WAYS)) throw new Error(`Unknown way "${way}", see support/ways.js`);
  return { annotation: [{ type, description }, ...(way ? [{ type: 'way', description: way }] : [])] };
}

/** Details of a test: what it checks and, if not the one of its describe block, its way through the backend. */
export const checks = (description, way) => details('checks', description, way);

/** Details of a describe block: what its tests are about and their way through the backend. */
export const about = (description, way) => details('about', description, way);

// Two logins of the same user at the same moment both insert a registry entry of the user
// (core-formProtectionSessionToken:<uid>), and the second one fails with a duplicate key. So the workers log
// in one after the other. A lock older than a minute was left by a stopped run.
const LOGIN_LOCK = join(tmpdir(), 'preview-token-tests-login.lock');
async function oneLoginAtATime(login) {
  for (;;) {
    try {
      mkdirSync(LOGIN_LOCK);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const age = Date.now() - (statSync(LOGIN_LOCK, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
      if (age > 60_000) rmSync(LOGIN_LOCK, { recursive: true, force: true });
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  try {
    return await login();
  } finally {
    rmSync(LOGIN_LOCK, { recursive: true, force: true });
  }
}

// browser.newContext() does not take the options of playwright.config.js
export const contextOptions = { ignoreHTTPSErrors: true, viewport: { width: 1500, height: 1300 } };

/**
 * Logs in to the backend in a new browser context and switches to the workspace, as the workspace
 * selector of the backend does. The choice is stored with the user. With null, the user stays where the backend puts
 * them. Returns { context, page }.
 */
export async function logIn(browser, user, workspace = 0) {
  const context = await browser.newContext(contextOptions);
  recordStatus(context);
  const page = await context.newPage();
  await page.goto(`${env.backend}/typo3/`);
  await page.fill('#t3-username', user);
  await page.fill('#t3-password', env.password);
  await oneLoginAtATime(async () => {
    await page.click('#t3-login-submit');
    await page.waitForURL(/typo3\/(main|module)/, { timeout: 15_000 });
  });

  if (workspace === null) return { context, page };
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
