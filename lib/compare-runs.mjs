// Compares test runs of make test: one line per test, one column per run.
//
//   node lib/compare-runs.mjs <output folder> <run folder> <run folder> [...]
//
// Reads results/<run>/tests.json (browser/support/test-list-reporter.js) and results/<run>/run.json, prints a
// summary and writes <output folder>/index.html from lib/compare-page.html. Each result links to the test in
// the HTML report of its run.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WAYS } from '../browser/support/ways.js';

const [output, ...runDirs] = process.argv.slice(2);
if (!output || runDirs.length < 2) {
  console.error('Usage: node lib/compare-runs.mjs <output folder> <run folder> <run folder> [...]');
  process.exit(2);
}

// The cases, projects in browser/playwright.config.js, in their order, with who runs them
const CASES = {
  guards: 'editor and admin, live workspace',
  'admin-live': 'admin, live workspace',
  'editor-workspace': 'editor, workspace 9200',
};
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const caseOrder = (name) => (name in CASES ? Object.keys(CASES).indexOf(name) : 99);

/** One run: run.json and tests.json of browser/support/test-list-reporter.js. */
function readRun(dir) {
  const meta = existsSync(join(dir, 'run.json')) ? readJson(join(dir, 'run.json')) : {};
  if (!existsSync(join(dir, 'tests.json'))) {
    console.error(`${dir} has no tests.json; runs before the Playwright projects cannot be compared.`);
    process.exit(2);
  }
  const report = `${relative(output, join(dir, 'report'))}/index.html`;
  const results = new Map();
  const tests = new Map();
  const list = readJson(join(dir, 'tests.json'))
    // The project is "<label> · <case>"
    .map((test) => ({ ...test, case: test.project.split(' · ').at(-1) }))
    .sort((a, b) => caseOrder(a.case) - caseOrder(b.case));
  for (const test of list) {
    const key = [test.case, test.file, test.describe, test.title].join(' › ');
    tests.set(key, { case: test.case, file: test.file, describe: test.describe, title: test.title, about: test.about ?? '', checks: test.checks ?? '', way: test.way ?? '' });
    results.set(key, {
      status: test.status,
      message: test.message,
      note: test.note ?? '',
      duration: test.duration,
      link: `${report}#?testId=${test.id}`,
    });
  }
  return { name: basename(dir), label: meta.label ?? basename(dir), meta, results, tests, report };
}

const runs = runDirs.map(readRun);
const letters = runs.map((_, index) => String.fromCharCode(65 + index));
// Runs from before the descriptions have none, so a row keeps the texts of the run that has them
const tests = new Map();
for (const [key, test] of runs.flatMap((run) => [...run.tests])) {
  const known = tests.get(key);
  tests.set(key, { ...test, about: test.about || known?.about || '', checks: test.checks || known?.checks || '', way: test.way || known?.way || '' });
}
const rows = [...tests].map(([key, test]) => ({
  ...test,
  results: runs.map((run) => run.results.get(key) ?? { status: 'not run' }),
}));
const differs = (row) => new Set(row.results.map((result) => result.status)).size > 1;
const different = rows.filter(differs);
const countsOf = (results) => {
  const counts = { passed: 0, failed: 0, flaky: 0, skipped: 0 };
  for (const result of results) counts[result.status] = (counts[result.status] ?? 0) + 1;
  return counts;
};

// Summary in the terminal
for (const [index, run] of runs.entries()) {
  const counts = Object.entries(countsOf(run.results.values())).filter(([, n]) => n > 0).map(([status, n]) => `${n} ${status}`);
  console.log(`${letters[index]} = ${run.label} (${run.name}): ${counts.join(', ') || 'no tests'}`);
}
console.log(`${rows.length} tests, ${rows.length - different.length} with the same result, ${different.length} different`);
if (runs.length === 2) {
  const only = (a, b) => different.filter((row) => row.results[a].status === 'passed' && row.results[b].status !== 'passed').length;
  console.log(`  passed only in A: ${only(0, 1)}, passed only in B: ${only(1, 0)}`);
}
for (const row of different.slice(0, 10)) {
  const statuses = row.results.map((result, index) => `${letters[index]} ${result.status}`).join(', ');
  console.log(`  ${row.case} › ${row.describe ? `${row.describe} › ` : ''}${row.title}: ${statuses}`);
}
if (different.length > 10) console.log(`  … ${different.length - 10} more on the page`);

// Per way through the backend: passed tests of each run
console.log('Backend ways:');
for (const [way, { title }] of [...Object.entries(WAYS), ['', { title: 'no way named (runs before the ways)' }]]) {
  const inWay = rows.filter((row) => row.way === way);
  if (inWay.length === 0) continue;
  const passed = runs.map((_, index) => `${letters[index]} ${inWay.filter((row) => row.results[index].status === 'passed').length}/${inWay.length}`);
  console.log(`  ${title}: ${passed.join(', ')}`);
}

// The page: lib/compare-page.html with the data
const data = {
  generated: new Date().toISOString(),
  cases: CASES,
  ways: WAYS,
  runs: runs.map((run, index) => ({
    letter: letters[index],
    label: run.label,
    name: run.name,
    core: run.meta.core ?? null,
    state: run.meta.state ?? null,
    checksum: run.meta.checksum ?? null,
    arguments: run.meta.arguments ?? '',
    time: run.meta.time ?? null,
    counts: countsOf(run.results.values()),
    report: run.report,
  })),
  rows,
};
const template = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'compare-page.html'), 'utf8');
mkdirSync(output, { recursive: true });
// "<" escaped, so that no text of a test can end the script element
writeFileSync(join(output, 'index.html'), template.replace('/*DATA*/null', () => JSON.stringify(data).replace(/</g, '\\u003c')));
console.log(`Page: ${join(output, 'index.html')}`);
