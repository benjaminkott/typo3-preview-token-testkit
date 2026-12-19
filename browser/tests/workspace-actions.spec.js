// The workspace preview (/typo3/workspace/preview-control) after an action of the workspace: the token in the address
// of its frame is used, so PreviewFrame.reload() loads the page with a new one. Only in the project editor-workspace.
import { about, checks, expect, test } from '../support/fixtures.js';
import { backend, site } from '../support/env.js';
import { sql } from '../support/instance.js';
import { expectShown } from '../support/shown.js';
import { VIEW } from '../support/windows.js';

const PAGE = 9237;
const PATH = '/mini/workspace/workspace-actions';
const LIVE = 'Live text';
const DRAFT = 'Draft of the test';

test.describe('Workspace preview after an action', about('workspace-editor changes the text of "Workspace actions" in the workspace and opens the workspace preview: one frame with the draft and one with the live page. Then a button of the preview discards or publishes the draft.', 'page-module'), () => {
  let page;
  let element;
  test.beforeAll(async ({ backendUser }) => {
    page = backendUser.page;
    element = (await sql(`SELECT uid FROM tt_content WHERE pid = ${PAGE} AND t3ver_wsid = 0`))[0][0];
  });
  // Publishing changes the live page. The next test and the next run need the old text.
  test.afterAll(() => sql(`UPDATE tt_content SET bodytext = '${LIVE}' WHERE uid = ${element}`));

  /** Changes the text in the workspace of the user, as the backend does, and opens the workspace preview. */
  async function openWithDraft() {
    await page.goto(`${backend}/typo3/module/web/layout?id=${PAGE}`);
    const view = page.frameLocator('#typo3-contentIframe').locator(VIEW).first();
    await expect(view).toBeVisible();
    const saved = await page.evaluate(async ([uid, text]) => {
      const response = await fetch(TYPO3.settings.ajaxUrls.record_process, {
        method: 'POST', body: new URLSearchParams({ [`data[tt_content][${uid}][bodytext]`]: text }),
      });
      return response.json();
    }, [element, DRAFT]);
    expect(saved.hasErrors, JSON.stringify(saved.messages)).toBe(false);
    const address = JSON.parse(await view.getAttribute('data-dispatch-args'))[0];
    await page.goto(new URL(address, backend).href);
    const shown = await expectShown(page, { heading: 'Workspace actions', by: 'token', workspace: '9200' });
    expect(shown.text).toContain(DRAFT);
    expect(shown.text).not.toContain(LIVE);
    return shown;
  }

  const liveText = () => page.frames().find((frame) => frame.url().startsWith(site + PATH) && frame.url().includes('ADMCMD_prev=LIVE'))
    ?.evaluate(() => document.body.innerText).catch(() => '');

  /** Clicks a button of the preview and confirms the dialog. */
  async function act(action) {
    await page.locator(`[data-action="${action}"]`).first().click();
    await page.locator('typo3-backend-modal button[name="ok"]').click();
  }

  test('discard', checks('"Discard" removes the draft. The workspace frame loads again with a new token and shows the live text in the workspace.'), async () => {
    const { token } = await openWithDraft();
    await act('discard');
    const shown = await expectShown(page, { heading: 'Workspace actions', by: 'token', workspace: '9200', status: 200 }, token);
    expect(shown.text).toContain(LIVE);
    expect(shown.text).not.toContain(DRAFT);
  });

  test('publish', checks('"Publish" makes the draft the live page. Both frames load again: the live frame shows the new text without a token, the workspace frame with a new one.'), async () => {
    const { token } = await openWithDraft();
    expect(await liveText(), 'live frame before').toContain(LIVE);
    await act('publish');
    const shown = await expectShown(page, { heading: 'Workspace actions', by: 'token', workspace: '9200', status: 200 }, token);
    expect(shown.text).toContain(DRAFT);
    await expect.poll(liveText, { timeout: 10_000 }).toContain(DRAFT);
  });
});
