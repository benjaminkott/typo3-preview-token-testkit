// What the preview frame of a backend page shows, for tests that follow one page after another.
import { expect } from '@playwright/test';
import { TOKEN_PARAMETER, previewFrame, statusOf, withTimeLimit } from './preview.js';

/** Reads the preview frame; null while it loads. */
export async function readShown(backendPage) {
  const frame = previewFrame(backendPage);
  const read = frame?.evaluate((parameter) => {
    const debug = JSON.parse(document.querySelector('#debug')?.textContent ?? 'null');
    const simulated = debug?.preview ?? {};
    return {
      heading: document.querySelector('h1')?.innerText ?? document.body.innerText.trim().slice(0, 120),
      status: performance.getEntriesByType('navigation')[0]?.responseStatus,
      by: simulated['authenticated by'] ?? '-',
      workspace: document.querySelector('#ws')?.innerText ?? '-',
      group: simulated['simulated group (ADMCMD_simUser)'] ?? '-',
      date: debug?.['what is visible']['date is simulated'] ? debug['what is visible'].date.slice(0, 10) : '-',
      path: location.pathname,
      token: new URL(location.href).searchParams.get(parameter),
      text: document.body.innerText,
    };
  }, TOKEN_PARAMETER);
  return read ? withTimeLimit(read, 1500, 'no state').then((shown) => ({ ...shown, status: statusOf(frame, shown.status) })).catch(() => null) : null;
}

/**
 * Waits until the preview frame shows this, e.g. { heading, by: 'token' }, and returns what it shows. With `oldToken`
 * it waits for an address with another token, so for a page that loaded after that one.
 */
export async function expectShown(backendPage, expected, oldToken = null) {
  let shown;
  await expect.poll(async () => {
    shown = await readShown(backendPage);
    return shown?.token && shown.token === oldToken ? 'still the page with the old token' : shown;
  }, { timeout: 12_000 }).toMatchObject(expected);
  // The script of the preview is a module, so it starts after the content
  await backendPage.waitForTimeout(500);
  return shown;
}
