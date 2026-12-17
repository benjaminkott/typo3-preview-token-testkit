// Builds the comparison of test runs: one row per test, one result per run. Shared by the comparison page
// (lib/compare/index.html, in the browser) and lib/compare-runs.mjs (the summary of make compare).
//
// A run is { name, meta, tests, report }: its folder name in results/, run.json, tests.json of
// browser/support/test-list-reporter.js and the address of its HTML report.

// The cases, projects in browser/playwright.config.js, in their order, with who runs them
export const CASES = {
  guards: 'editor and admin, live workspace',
  'admin-live': 'admin, live workspace',
  'editor-workspace': 'editor, workspace 9200',
};
const caseOrder = (name) => (name in CASES ? Object.keys(CASES).indexOf(name) : 99);

export const STATUSES = ['passed', 'failed', 'flaky', 'skipped'];

export function countsOf(results) {
  const counts = { passed: 0, failed: 0, flaky: 0, skipped: 0 };
  for (const result of results) counts[result.status] = (counts[result.status] ?? 0) + 1;
  return counts;
}

export const differs = (row) => new Set(row.results.map((result) => result.status)).size > 1;


/** The comparison of the runs, in their order: { runs, rows }. */
export function buildComparison(runs) {
  const tests = new Map();
  const results = runs.map((run) => {
    const byKey = new Map();
    const list = run.tests
      // The project is "<label> · <case>"
      .map((test) => ({ ...test, case: test.project.split(' · ').at(-1) }))
      .sort((a, b) => caseOrder(a.case) - caseOrder(b.case));
    for (const test of list) {
      const key = [test.case, test.file, test.describe, test.title].join(' › ');
      // Runs from before the descriptions and ways have none, so a row keeps the texts of a run that has them
      const known = tests.get(key);
      tests.set(key, {
        case: test.case, file: test.file, describe: test.describe, title: test.title,
        about: test.about || known?.about || '', checks: test.checks || known?.checks || '', way: test.way || known?.way || '',
      });
      byKey.set(key, {
        status: test.status,
        message: test.message,
        note: test.note ?? '',
        duration: test.duration,
        link: `${run.report}#?testId=${test.id}`,
      });
    }
    return byKey;
  });
  const rows = [...tests].map(([key, test]) => ({ ...test, results: results.map((byKey) => byKey.get(key) ?? { status: 'not run' }) }));
  return {
    runs: runs.map((run, index) => ({
      letter: String.fromCharCode(65 + index),
      label: run.meta.label ?? run.name,
      name: run.name,
      core: run.meta.core ?? null,
      tests: run.meta.tests ?? null,
      state: run.meta.state ?? null,
      checksum: run.meta.checksum ?? null,
      arguments: run.meta.arguments ?? '',
      time: run.meta.time ?? null,
      counts: countsOf(results[index].values()),
      report: run.report,
    })),
    rows,
  };
}
