// The windows and frames that the "View" buttons of the backend open, and the frame of the preview module.
import { expect } from '@playwright/test';
import { poll } from './preview.js';

/** The "View" button in the doc header of a module. */
export const VIEW = '.module-docheader [data-dispatch-action="TYPO3.WindowManager.localOpen"]';

/**
 * Waits until a click on the "View" button of a module works. The button shows before that:
 * - the script of the backend that handles the click starts later. The backend cancels a click on an element with an
 *   unknown action and does nothing else, so such a click shows that it has started;
 * - the page tree moves the frame of the module when it appears, so the click would end on another element.
 */
export async function expectViewReady(view) {
  await expect(view).toBeVisible();
  await expect(view.page().locator('[role="treeitem"]').first()).toBeVisible();
  let last = null;
  await expect.poll(async () => {
    const handled = await view.evaluate(() => {
      const probe = document.createElement('span');
      probe.dataset.dispatchAction = 'kit-unknown-action';
      document.body.append(probe);
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      probe.dispatchEvent(click);
      probe.remove();
      return click.defaultPrevented;
    });
    const box = JSON.stringify(await view.boundingBox());
    const still = box === last;
    last = box;
    return handled && still;
  }, { message: 'the backend handles a click and the button stays in its place', timeout: 10_000, intervals: [200] }).toBe(true);
}

/** What each frame of a page shows that is a page of the mini site. */
export const readFrames = (page) => Promise.all(page.frames().map((frame) => frame.evaluate(() => {
  const debug = document.querySelector('#debug');
  return {
    url: location.href,
    heading: document.querySelector('h1')?.innerText ?? document.body.innerText.slice(0, 60),
    authenticatedBy: debug ? JSON.parse(debug.textContent).preview['authenticated by'] : '-',
    workspace: document.querySelector('#ws')?.innerText ?? '-',
  };
}).catch(() => null))).then((frames) => frames.filter((frame) => frame?.url.includes('/mini/')));

/** The frame of the workspace preview with the live page, which gets no token. */
export const isLiveFrame = (frame) => frame.url.includes('ADMCMD_prev=LIVE');

const isPreviewedPage = (frame) => !isLiveFrame(frame) && frame.authenticatedBy !== '-';

/**
 * Waits until `page` shows a page of the mini site and reads it: the frame with the page (in a workspace the
 * frame of the workspace version) and the frame with the live page, if there is one. With `withLiveFrame` it also
 * waits for the live frame. Null if nothing shows within 15 seconds.
 */
export async function readShownPage(page, withLiveFrame = false) {
  const frames = await poll(async () => {
    const found = await readFrames(page);
    return found.some(isPreviewedPage) && (!withLiveFrame || found.some(isLiveFrame)) ? found : null;
  });
  return frames && { page: frames.find(isPreviewedPage), live: frames.find(isLiveFrame) };
}

/**
 * Clicks, waits for the new window of `context` and reads it: its address, the frame with the page and in a
 * workspace preview the frame with the live page. Closes the window.
 */
export async function openWindow(context, click, withLiveFrame = false) {
  const [popup] = await Promise.all([context.waitForEvent('page', { timeout: 10_000 }), click()]);
  try {
    await popup.waitForLoadState();
    const shown = await readShownPage(popup, withLiveFrame);
    expect(shown, `the window ${popup.url()} shows the page`).toBeTruthy();
    return { address: popup.url(), ...shown };
  } finally {
    await popup.close();
  }
}
