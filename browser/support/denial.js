// How the backend and the site deny a preview: HTTP 403 with one of two messages, never the live page or
// "Page not found". Labels: core.preview:denied.notAvailable and core.preview:denied.outOfScope.
import { expect } from '@playwright/test';
import { TOKEN_PARAMETER, previewFrame, statusOf, withTimeLimit } from './preview.js';

/** The token or the request is not accepted, or the user has no access to the backend or the workspace. */
export const NOT_AVAILABLE = 'This preview is not available.';
/** The user has no access to the site, the language or the page. */
export const OUT_OF_SCOPE = 'This page is not part of the preview.';

/** The messages of a denial that a text contains. */
export const deniedMessages = (text) => [NOT_AVAILABLE, OUT_OF_SCOPE].filter((message) => text.includes(message));

/** The answer { status, text } is 403 with exactly this message and shows no page of the mini site. */
export function expectDenied(answer, message, note = 'denial') {
  expect({ status: answer.status, messages: deniedMessages(answer.text) }, note).toEqual({ status: 403, messages: [message] });
  expect(answer.text, note).not.toContain('Text of ');
}

/** Same for an answer of the site, which shows the message in a paragraph. */
export function expectDeniedBySite(answer, message, note) {
  expectDenied(answer, message, note);
  expect(answer.text, note).toContain(`<p>${message}</p>`);
}

/** What the preview frame shows: path, value of the token parameter, HTTP status and the whole text. */
async function readFrame(page) {
  const frame = previewFrame(page);
  const read = frame?.evaluate((parameter) => ({
    path: location.pathname,
    token: new URL(location.href).searchParams.get(parameter),
    status: performance.getEntriesByType('navigation')[0]?.responseStatus,
    text: document.body.innerText.trim().slice(0, 200),
  }), TOKEN_PARAMETER);
  return read ? withTimeLimit(read, 1500, 'no state').then((shown) => ({ ...shown, status: statusOf(frame, shown.status) })).catch(() => null) : null;
}

/**
 * The preview frame ends on the denial of the site for `path` and stays there: the denial page may ask for a new
 * token once. With `emptyToken`, the frame opened the address with an empty token, as the backend issued none.
 * The backend stays open.
 */
export async function expectDeniedInFrame(page, message, path, emptyToken = false) {
  const denial = { path, status: 403, text: message, ...(emptyToken ? { token: '' } : {}) };
  await expect.poll(() => readFrame(page), { message: 'the frame shows the denial', timeout: 12_000 }).toMatchObject(denial);
  await page.waitForTimeout(1000);
  expect(await readFrame(page), 'the denial stays').toMatchObject(denial);
  expect(page.url(), 'the backend stays open').toContain('/typo3/');
}
