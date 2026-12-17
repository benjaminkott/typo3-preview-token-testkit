import { defineConfig, devices } from '@playwright/test';
import { runLabel } from './support/run-label.js';

// Folder for the test list and the blob report of run-tests.sh; without it, only the HTML report in playwright-report/
const reportDir = process.env.REPORT_DIR;
// Names the run in the reports, e.g. "chain 24fc314 · guards"
const label = runLabel();
const browserTests = /(backend-buttons|interaction|compare)\.spec\.js/;

export default defineConfig({
  testDir: 'tests',
  // All tests use the same TYPO3 instance and the same backend users, one after the other
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: reportDir ? `${reportDir}/report` : 'playwright-report' }],
    // For ./run-tests.sh compare and ./run-tests.sh report
    ...(reportDir ? [
      ['./support/test-list-reporter.js', { outputFile: `${reportDir}/tests.json` }],
      ['blob', { outputDir: `${reportDir}/blob` }],
    ] : []),
  ],
  outputDir: reportDir ? `${reportDir}/artifacts` : 'test-results',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1500, height: 1300 },
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
  },
  // The three cases. Each project logs its users in and puts them into its workspace itself,
  // so they run in any order and alone, e.g. --project "*editor-workspace".
  projects: [
    // editor, and admin for "Read-only", in the live workspace
    { name: `${label} · guards`, testMatch: 'guards.spec.js' },
    { name: `${label} · admin-live`, testMatch: browserTests, use: { miniUser: 'admin', miniWorkspace: 0 } },
    { name: `${label} · editor-workspace`, testMatch: browserTests, use: { miniUser: 'editor', miniWorkspace: 9200 } },
  ],
});
