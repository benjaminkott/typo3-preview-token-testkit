import { defineConfig, devices } from '@playwright/test';

const reportDir = process.env.REPORT_DIR;
// Name of the run in the reports, e.g. "chain 24fc314 · guards"; run-tests.sh sets it
const runName = process.env.RUN_NAME ?? 'local';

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
      ['json', { outputFile: `${reportDir}/results.json` }],
      ['blob', { outputDir: `${reportDir}/blob` }],
    ] : []),
  ],
  projects: [{ name: runName }],
  outputDir: reportDir ? `${reportDir}/artifacts` : 'test-results',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1500, height: 1300 },
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
  },
});
