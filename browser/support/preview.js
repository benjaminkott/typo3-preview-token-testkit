// Helpers around the preview module and the preview frame.
import * as env from './env.js';

export const TOKEN_PARAMETER = '__t3ct';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Calls read() every 250 ms until it returns a value, at most `seconds` long. Returns the value or null. */
export async function poll(read, seconds = 15) {
  for (let tries = seconds * 4; tries > 0; tries--) {
    await sleep(250);
    const value = await read();
    if (value) return value;
  }
  return null;
}

/** Rejects with `message` if the promise takes longer than `ms`. */
export async function withTimeLimit(promise, ms, message) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  try {
    return await Promise.race([promise, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** Runs read() in each frame of the page and returns the first result that is not empty. */
export async function readFromFrames(page, read) {
  for (const frame of page.frames()) {
    const value = await frame.evaluate(read).catch(() => null);
    if (value) return value;
  }
  return null;
}

/**
 * Asks the backend for a token, as the preview module does. `fields` are address, origin and pageId.
 * Returns the HTTP status and the address with the token, or null if the backend refused.
 */
export function requestToken(backendPage, fields) {
  return backendPage.evaluate(async (body) => {
    const response = await fetch(TYPO3.settings.ajaxUrls.preview_token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
    });
    let json = null;
    try {
      json = await response.json();
    } catch {}
    return { status: response.status, address: json?.address ?? null };
  }, fields);
}

/**
 * Sends a token request from the page in the frame to the backend window, as the navigation script does.
 * Returns "TOKEN <address>", "no token" or, after 3 seconds, "no answer".
 */
export function askForToken(frame, address) {
  return frame.evaluate(([wanted, parameter]) => new Promise((resolve) => {
    const id = 70000 + Math.floor(Math.random() * 1e6);
    const listener = (event) => {
      if (event.data?.id !== id) return;
      removeEventListener('message', listener);
      // A denied request can get the address with an empty token
      const token = event.data.address && new URL(event.data.address).searchParams.get(parameter);
      resolve(token ? `TOKEN ${event.data.address}` : 'no token');
    };
    addEventListener('message', listener);
    window.parent.postMessage({ type: 'typo3:preview:token-request', id, address: wanted }, '*');
    setTimeout(() => resolve('no answer'), 3000);
  }), [address, TOKEN_PARAMETER]);
}

/** Absolute address of the AJAX route that issues the tokens. */
export async function tokenRoute(backendPage) {
  const path = await backendPage.evaluate(() => TYPO3.settings.ajaxUrls.preview_token);
  return new URL(path, env.backend).href;
}

/** Opens the preview module of the backend for a page. */
export function openPreviewModule(backendPage, pageId, language = 0) {
  return backendPage.goto(`${env.backend}/typo3/module/page-preview?languages[0]=${language}&id=${pageId}`);
}

// The links of previewPageLink(), by browser context of the user and page
const previewPageLinks = new WeakMap();

/**
 * The link of the "View" button of the preview module for a hidden page: /typo3/preview?url=…&page=… with the route
 * token of the user { context, page }, or null if there is no such button.
 */
export async function previewPageLink(user, pageId) {
  if (!previewPageLinks.has(user.context)) previewPageLinks.set(user.context, new Map());
  const links = previewPageLinks.get(user.context);
  if (!links.has(pageId)) {
    await openPreviewModule(user.page, pageId);
    const view = user.page.frameLocator('#typo3-contentIframe').locator('.module-docheader [href*="/typo3/preview"]').first();
    const href = await view.getAttribute('href', { timeout: 15_000 }).catch(() => null);
    links.set(pageId, href && new URL(href, env.backend).href);
  }
  return links.get(pageId);
}

/**
 * Chrome asks before a public website may open a local address. Granted, so that an attack of `origin` really arrives.
 * Firefox and WebKit do not know this permission; WebKit then opens no page in the context at all.
 */
export async function allowLocalAddresses(context, origin) {
  if (env.engine !== 'chromium') return;
  for (const permission of ['local-network-access', 'local-network', 'loopback-network']) {
    await context.grantPermissions([permission], { origin }).catch(() => {});
  }
}

// Status of the last document that the server sent for each frame
const answers = new WeakMap();

/** Remembers the status of each document in the frames of a browser context, for statusOf(). */
export function recordStatus(context) {
  context.on('response', (response) => {
    const isRedirect = response.status() >= 300 && response.status() < 400;
    if (response.request().resourceType() !== 'document' || isRedirect) return;
    try {
      answers.set(response.frame(), response.status());
    } catch {
      // The first document of a new window can come before its frame exists; only the preview frame counts here
    }
  });
}

/**
 * Status of the document in a frame. `measured` is responseStatus of the Performance API in the frame. Chromium has it.
 * Firefox gives 0 and WebKit nothing for the preview frame, so there it is the status of the answer of the server.
 */
export const statusOf = (frame, measured) => measured || answers.get(frame);

/**
 * The frame of the preview module that shows the site. In a workspace the module has a second frame
 * with the live page, which gets no token; it is left out.
 */
export function previewFrame(backendPage, siteUrl = null) {
  const sites = siteUrl ? [siteUrl] : [`${env.site}/mini`, `${env.backend}/mini`];
  return backendPage
    .frames()
    .find((frame) => frame !== backendPage.mainFrame()
      && !/ADMCMD_prev=LIVE/.test(frame.url())
      && sites.some((url) => frame.url().startsWith(url)));
}

/** Text with the token cut after four characters, for messages. */
export const hideToken = (text) => String(text).replace(/(__t3ct=.{4})[^&"'\s]*/g, '$1…');
