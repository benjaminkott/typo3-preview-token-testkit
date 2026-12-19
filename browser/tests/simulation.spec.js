// The simulated date and frontend user group of a preview stay on the next page of the frame (98719). The user and
// the workspace come from the project in playwright.config.js. The links and forms are plain HTML, see
// TargetsController: their addresses name no date and no group.
import { about, checks, expect, test } from '../support/fixtures.js';
import { site } from '../support/env.js';
import { openPreviewModule, previewFrame } from '../support/preview.js';
import { expectShown } from '../support/shown.js';

const GROUP = '9200';
const TARGETS_PAGE = { id: 9285, heading: 'Targets hidden page' };
// Two pages that only show with the same simulation
const KINDS = {
  group: {
    name: 'for a frontend user group',
    from: { id: 9281, key: 'group-one', heading: 'Group page one' },
    to: { key: 'group-two', heading: 'Group page two' },
    simulation: { group: GROUP, date: '-' },
    own: '#own-group',
  },
  date: {
    name: 'with a start date in the future',
    from: { id: 9283, key: 'scheduled-one', heading: 'Scheduled page one' },
    to: { key: 'scheduled-two', heading: 'Scheduled page two' },
    simulation: { group: '-', date: '2031-01-01' },
    own: '#own-date',
  },
};

let page;
let workspace;
test.beforeAll(({ backendUser, miniWorkspace }) => {
  page = backendUser.page;
  workspace = String(miniWorkspace);
});

const click = (selector) => previewFrame(page).click(selector);
const ways = {
  'a link': (key) => click(`#link-${key}`),
  'location.assign()': (key) => previewFrame(page).evaluate((selector) => {
    location.assign(document.querySelector(selector).href);
  }, `#link-${key}`),
  'a redirect record': (key) => click(`#redirect-${key}`),
  'a GET form': (key) => click(`#get-${key} input[type=submit]`),
  'a POST form': (key) => click(`#post-${key} input[type=submit]`),
};

/** Opens the preview module for a page and waits until the frame shows it with a token. */
async function openModule({ id, heading }, simulation = { group: '-', date: '-' }) {
  await openPreviewModule(page, id);
  return expectShown(page, { heading, by: 'token', workspace, ...simulation });
}

for (const { name, from, to, simulation, own } of Object.values(KINDS)) {
  const simulated = simulation.group === '-' ? 'date' : 'frontend user group';

  test.describe(`Simulated ${simulated}`, about(`The preview module shows "${from.heading}", a page ${name}, with the simulated ${simulated}. The frame then goes to "${to.heading}", which needs the same.`, 'preview-module'), () => {
    const shownNext = { heading: to.heading, by: 'token', workspace, status: 200, ...simulation };

    for (const [way, go] of Object.entries(ways)) {
      test(`${way} to the next page`, checks(`${way[0].toUpperCase()}${way.slice(1)} without a ${simulated} in its address leads to "${to.heading}", shown with a token and the same simulated ${simulated}.`), async () => {
        const { token } = await openModule(from, simulation);
        await go(to.key);
        await expectShown(page, { ...shownNext, workspace }, token);
      });
    }

    test('a reload', checks(`After a link to "${to.heading}", a reload shows it again with a new token and the simulated ${simulated}.`), async () => {
      const first = await openModule(from, simulation);
      await click(`#link-${to.key}`);
      const second = await expectShown(page, { ...shownNext, workspace }, first.token);
      await previewFrame(page).evaluate(() => location.reload());
      await expectShown(page, { ...shownNext, workspace }, second.token);
    });

    test('back', checks(`After a link to "${to.heading}", history.back() shows "${from.heading}" with a new token and the simulated ${simulated}.`), async () => {
      const first = await openModule(from, simulation);
      await click(`#link-${to.key}`);
      const second = await expectShown(page, { ...shownNext, workspace }, first.token);
      await previewFrame(page).evaluate(() => history.back());
      await expectShown(page, { heading: from.heading, by: 'token', workspace, ...simulation }, second.token);
    });
  });

  // The backend decides by the page of the preview module what the frame simulates
  test.describe(`No ${simulated} from the page itself`, about(`The preview module shows "${TARGETS_PAGE.heading}", a hidden page without a simulation. The frame then goes to "${to.heading}", a page ${name}.`, 'preview-module'), () => {
    /**
     * The frame ends on an error page of the site for `to`, without its content: the same one as with the cookie of
     * the backend. The core answers 403 for a page of a frontend user group, but 404 in a workspace.
     */
    async function expectNotShown() {
      const isDenied = simulation.group !== '-' && workspace === '0';
      const shown = await expectShown(page, { path: new URL(`${site}/mini/simulation/${to.heading.toLowerCase().replaceAll(' ', '-')}`).pathname, by: '-' });
      expect(shown.status, `the frame shows ${shown.heading}`).toBe(isDenied ? 403 : 404);
      expect(shown.text).toContain(isDenied ? 'ID was not an accessible page' : 'The requested page does not exist');
      expect(shown.text).not.toContain('Text of');
    }

    test('a link to a page that needs it', checks(`A link to "${to.heading}": the site shows its own error page, not the page.`), async () => {
      await openModule(TARGETS_PAGE);
      await click(`#link-${to.key}`);
      await expectNotShown();
    });

    test('a link to a page that needs it, with the cookie (control)', checks(`The same link on the host of the backend, where the cookie opens the preview: the same error page.`), async () => {
      await openPreviewModule(page, TARGETS_PAGE.id + 100);
      await expectShown(page, { heading: TARGETS_PAGE.heading, by: 'cookie', workspace });
      await click(`#link-${to.key}`);
      await expectNotShown();
    });

    test('a link that names it', checks(`A link to "${to.heading}" with a ${simulated} in its address: the backend removes it, so the page in the frame cannot choose it.`), async () => {
      await openModule(TARGETS_PAGE);
      await click(own);
      await expectNotShown();
    });

    test('a script that names it', checks(`The same address opened by location.assign(): the site shows its own error page, not the page.`), async () => {
      await openModule(TARGETS_PAGE);
      await previewFrame(page).evaluate((selector) => { location.assign(document.querySelector(selector).href); }, own);
      await expectNotShown();
    });
  });
}
