// The preview with a token has to show the same as the preview with the backend cookie.
// The mini site has the same pages twice: below root 9200 on its own host (preview with a token) and below
// root 9300 on the host of the backend (preview with the cookie). Page 9200+n is compared with page 9300+n.
// The user and the workspace come from the project in playwright.config.js.
import { checks, expect, test } from '../support/fixtures.js';
import * as env from '../support/env.js';
import { TOKEN_PARAMETER, openPreviewModule, poll } from '../support/preview.js';

const TOKEN_ROOT = 9200;
const COOKIE_ROOT = 9300;
// Pages below the roots, in English
const PAGES = [0, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 31, 32, 33, 34, 35, 36, 41, 42, 43, 44, 52, 54, 57, 61, 62, 63];
// Titles of the pages, for the descriptions
const TITLES = {
  0: 'root page', 11: 'Visible', 12: 'Hidden', 13: 'Hidden with subpages', 14: 'Below a hidden page', 15: 'Scheduled', 16: 'Expired',
  17: 'Not in menu', 18: 'Frontend group only', 19: 'Shortcut to Hidden', 20: 'Hide at login', 31: 'Unchanged', 32: 'Renamed',
  33: 'Hidden in workspace', 34: 'Shown in workspace', 35: 'Deleted in workspace', 36: 'Moved in workspace', 41: 'Content visible page',
  42: 'Content hidden page', 43: 'Content workspace changes', 44: 'Content workspace changes on a hidden page', 52: 'Navigation hidden page',
  54: 'Forms hidden page', 57: 'Hidden without access for editor', 61: 'Translated', 62: 'Hidden translation', 63: 'Hidden page with translation',
};
// Pages that are also compared in German
const GERMAN_PAGES = [61, 62, 63];
// The titles of the two roots differ by design
const ROOT_TITLES = /Mini site \((own host, token|backend host, cookie)\)/g;

// Fields of the debug panel that differ by design between the two ways to the preview
const DIFFERENT_BY_DESIGN = {
  preview: ['authenticated by', 'backend window', 'token is for', 'workspace keyword (ADMCMD_prev)'],
  'backend user': ['class'],
  request: ['address', 'Sec-Fetch-Site', 'Referer', 'cookies'],
  page: ['site'],
  'what is visible': ['date'],
  'cache and version': ['why not', 'checkout'],
};

let page;
// Status of each document the browser loaded, by address
const documentStatus = {};

test.beforeAll(async ({ backendUser }) => {
  page = backendUser.page;
  page.on('response', (response) => {
    if (response.request().resourceType() === 'document') {
      documentStatus[response.url().replace(/#.*/, '')] = response.status();
    }
  });
});

/** Runs in the frame: what the page shows, in a form that can be compared. */
function readPage() {
  const text = (element) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const tree = (list) => [...(list?.children ?? [])].map((item) => {
    const sublist = item.querySelector(':scope > ul');
    return text(item.querySelector(':scope > a')) + (sublist ? `{${tree(sublist)}}` : '');
  }).join(', ');
  const describeElement = (element) => {
    const image = element.querySelector('img');
    const changed = /Workspace text/.test(element.textContent) ? ' [changed]' : '';
    const imageNote = image ? ` [image ${new URL(image.src).pathname.includes('_processed_') ? 'cropped' : 'original'}]` : '';
    return text(element.querySelector('header')) + changed + imageNote;
  };

  if (!document.querySelector('#ws')) {
    return { body: text(document.body).replace(/Request: \w+.*/, '').slice(0, 160) };
  }
  document.querySelectorAll('img').forEach((image) => { image.loading = 'eager'; });
  return {
    debug: JSON.parse(document.querySelector('#debug').textContent),
    workspace: text(document.querySelector('#ws')),
    heading: text(document.querySelector('h1')),
    menu: tree(document.querySelector('#main-menu > ul')),
    breadcrumb: tree(document.querySelector('.breadcrumb > ul')),
    languages: text(document.querySelector('.languages')),
    elements: [...document.querySelectorAll('main .frame')].map(describeElement).join(' | '),
  };
}

/** Opens the preview module for a page and reads what its frame shows. */
async function readPreview(pageId, language) {
  await openPreviewModule(page, pageId, language);
  const siteUrl = pageId < COOKIE_ROOT ? `${env.site}/mini` : `${env.backend}/mini`;
  // In a workspace a second frame shows the live page
  const frames = () => page.frames().filter((f) => f.url().startsWith(siteUrl) && !/ADMCMD_prev=LIVE/.test(f.url()));
  let frame = await poll(() => frames().find((f) => !language || f.url().includes('/mini/de/')));
  if (!frame) return { body: 'no frame' };
  await frame.waitForLoadState('load').catch(() => {});
  await page.waitForTimeout(300);
  frame = frames()[0] ?? frame;
  const shown = await frame.evaluate(readPage);
  return { ...shown, status: documentStatus[frame.url().replace(/#.*/, '')], token: frame.url().includes(`${TOKEN_PARAMETER}=`) };
}

/** Removes what differs by design, so that the rest can be compared. */
function comparable(read, otherAuthenticatedBy) {
  // Whether the address has a token is checked by the interaction tests
  const { token, ...shown } = read;
  if (!shown.debug) return shown;
  const debug = structuredClone(shown.debug);
  for (const [group, keys] of Object.entries(DIFFERENT_BY_DESIGN)) {
    for (const key of keys) delete debug[group][key];
  }
  const authenticatedBy = shown.debug.preview['authenticated by'];
  if (authenticatedBy.startsWith('nobody') || otherAuthenticatedBy?.startsWith('nobody')) {
    // A visitor sees the page: the address has no token and there is no backend user
    delete debug['backend user'];
  } else {
    // Tested on its own: with a token the user is read-only and nothing is cached
    delete debug['backend user']['may edit this page'];
  }
  delete debug['cache and version']['page cache allowed'];
  // The uids differ between the two roots; whether there is one has to be the same
  for (const key of ['uid', 'uid of the version', 'uid of the translation']) debug.page[key] = debug.page[key] > 0;
  return { ...shown, debug };
}

const asText = (value) => String(JSON.stringify(value)).replace(ROOT_TITLES, 'ROOT');

/** The paths where two values differ, e.g. "/debug/page/hidden: token=true cookie=false". */
function differences(withToken, withCookie, path = '') {
  const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
  if (isObject(withToken) && isObject(withCookie)) {
    const keys = new Set([...Object.keys(withToken), ...Object.keys(withCookie)]);
    return [...keys].flatMap((key) => differences(withToken[key], withCookie[key], `${path}/${key}`));
  }
  return asText(withToken) === asText(withCookie) ? [] : [`${path}: token=${asText(withToken)} cookie=${asText(withCookie)}`];
}

const cases = [...PAGES.map((offset) => [offset, 0]), ...GERMAN_PAGES.map((offset) => [offset, 1])];
for (const [offset, language] of cases) {
  test(`page ${offset}${language ? ' de' : ''}`, checks(`"${TITLES[offset]}"${language ? ' in German' : ''}: the preview with a token (page ${TOKEN_ROOT + offset} on its own host) shows the same as the preview with the cookie (page ${COOKIE_ROOT + offset} on the host of the backend): heading, menu, breadcrumb, languages, elements and the debug panel, without the fields that differ by design. With a token, the user may not edit and the page is not cached.`, 'preview-module'), async () => {
    const withToken = await readPreview(TOKEN_ROOT + offset, language);
    const withCookie = await readPreview(COOKIE_ROOT + offset, language);
    test.info().annotations.push({
      type: 'shown with token',
      description: `${withToken.status} ${withToken.token ? 'token' : '-'} ws=${withToken.workspace} "${withToken.heading ?? withToken.body}"`
        + ` menu=${withToken.menu} crumb=${withToken.breadcrumb} :: ${withToken.elements}`.replace(ROOT_TITLES, 'ROOT'),
    });

    const tokenBy = withToken.debug?.preview['authenticated by'];
    const cookieBy = withCookie.debug?.preview['authenticated by'];
    if (tokenBy === 'token') {
      expect.soft(withToken.debug['backend user']['may edit this page'], 'the user of a token may not edit').toBeFalsy();
      expect.soft(withToken.debug['cache and version']['page cache allowed'], 'a preview with a token is not cached').toBeFalsy();
    }
    expect(differences(comparable(withToken, cookieBy), comparable(withCookie, tokenBy))).toEqual([]);
  });
}
