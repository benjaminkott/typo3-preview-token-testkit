// Requests of a visitor of the site with and without a token, by default for the page "Hidden".
import * as env from './env.js';
import { expect } from '@playwright/test';
import { TOKEN_PARAMETER, previewPageLink } from './preview.js';

export const HIDDEN_PAGE = 9212;
export const hidden = `${env.site}/mini/pages/hidden`;
export const noRedirect = { maxRedirects: 0, failOnStatusCode: false };

// Request headers of the browser, by what loads the address
export const IN_FRAME = { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'cross-site' };
export const IN_WINDOW = { 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'none' };

/** Requests an address as a visitor of the site, by default as a frame. */
export async function visit(visitor, url, headers = IN_FRAME) {
  const response = await visitor.request.get(url, { headers, ...noRedirect });
  return {
    status: response.status(),
    text: await response.text(),
    headers: response.headers(),
    headerList: response.headersArray(),
  };
}

export const showsHiddenPage = (answer) => answer.status === 200 && answer.text.includes('Text of Hidden');

/**
 * Address with a new token, by default for the hidden page, or null: the editor opens the link of the "View" button
 * of the preview module, with `address` in it, and the address of the frame on that backend page has the token.
 * Nothing loads the frame, so the token is unused.
 */
export async function tokenFromPreviewPage(editor, address = hidden) {
  const link = await previewPageLink(editor, HIDDEN_PAGE);
  if (!link) return null;
  const url = new URL(link);
  url.searchParams.set('url', address);
  const response = await editor.context.request.get(url.href, noRedirect);
  const src = (await response.text()).match(/<iframe[^>]*\ssrc="([^"]*)"/)?.[1]?.replaceAll('&amp;', '&');
  return src?.includes(`${TOKEN_PARAMETER}=`) ? new URL(src, env.backend).href : null;
}

/** Address with a new token for the hidden page from the preview page; fails the test if the backend issues none. */
export async function validToken(editor) {
  const address = await tokenFromPreviewPage(editor);
  expect(address, 'the backend issues a token for the hidden page').toContain(`${TOKEN_PARAMETER}=`);
  return address;
}
