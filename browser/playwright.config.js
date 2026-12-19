import { defineConfig, devices } from '@playwright/test';
import { runLabel } from './support/run-label.js';

// Folder for the test list and the blob report of make test; without it (a run by hand), only the HTML report in
// results/manual/, which https://results.<project>.ddev.site/manual/ shows
const reportDir = process.env.REPORT_DIR;
// Names the run in the reports, e.g. "chain cac57fd · guards"
const label = runLabel();
// Files for the project guards and for the two others. With the cookie on both hosts there is no token, so the tests
// of the token do not fit; another cookie name only gets a short run.
const variant = process.env.VARIANT || 'default';
const ALL = [
  /(guards|foreign|settings|instance|other-site)\.spec\.js/,
  /(backend-buttons|uniform|interaction|compare|simulation|csp)\.spec\.js/,
  // Only in the workspace
  /workspace-actions\.spec\.js/,
];
const [guardTests, browserTests, workspaceTests = []] = {
  'cookie-domain': [/settings\.spec\.js/, /cookie-domain\.spec\.js/],
  'cookie-domain-sys': [/settings\.spec\.js/, /cookie-domain\.spec\.js/],
  'cookie-name': [/(foreign|settings)\.spec\.js/, /(backend-buttons|uniform)\.spec\.js/],
}[variant] ?? ALL;

export default defineConfig({
  testDir: 'tests',
  // The tests of a file run one after the other. Files and projects run at the same time: each project has its
  // own user or the same workspace, as the backend stores the workspace with the user. WORKERS=1 runs one at a time.
  workers: Number(process.env.WORKERS || 3),
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: reportDir ? `${reportDir}/report` : '../results/manual' }],
    // For make compare and make report
    ...(reportDir ? [
      ['./support/test-list-reporter.js', { outputFile: `${reportDir}/tests.json` }],
      ['blob', { outputDir: `${reportDir}/blob` }],
    ] : []),
  ],
  outputDir: reportDir ? `${reportDir}/artifacts` : 'test-results',
  use: {
    ...devices[{ firefox: 'Desktop Firefox', webkit: 'Desktop Safari' }[process.env.ENGINE] ?? 'Desktop Chrome'],
    viewport: { width: 1500, height: 1300 },
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
    // SLOWMO=500 waits 500 ms before each action, to follow a run with --headed
    launchOptions: { slowMo: Number(process.env.SLOWMO || 0) },
  },
  // The three cases. Each project logs its users in and puts them into its workspace itself,
  // so they run in any order and alone, e.g. --project "*editor-workspace".
  projects: [
    // editor, and admin for "Read-only", in the live workspace
    { name: `${label} · guards`, testMatch: guardTests },
    { name: `${label} · admin-live`, testMatch: browserTests, use: { miniUser: 'admin', miniWorkspace: 0 } },
    { name: `${label} · editor-workspace`, testMatch: [browserTests, workspaceTests].flat(), use: { miniUser: 'workspace-editor', miniWorkspace: 9200 } },
  ],
});
