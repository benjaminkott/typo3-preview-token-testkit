// Compares test runs of run-tests.sh: one line per test, one column per run.
//
//   node lib/compare-runs.mjs <output folder> <run folder> <run folder> [...]
//
// Reads results/<run>/<case>/results.json (JSON reporter of Playwright) and results/<run>/run.json, prints a
// summary and writes <output folder>/index.html from lib/compare-page.html. Each result links to the test in
// the HTML report of its run.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const [output, ...runDirs] = process.argv.slice(2);
if (!output || runDirs.length < 2) {
  console.error('Usage: node lib/compare-runs.mjs <output folder> <run folder> <run folder> [...]');
  process.exit(2);
}

// The cases of run-tests.sh, in their order, with who runs them
const CASES = {
  guards: 'editor and admin, live workspace',
  'admin-live': 'admin, live workspace',
  'editor-workspace': 'editor, workspace 9200',
};
const STATUS = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' };
const withoutColors = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const caseOrder = (name) => (name in CASES ? Object.keys(CASES).indexOf(name) : 99);

/** All tests of a JSON report, with the titles of their describe blocks. */
function* testsOf(suite, describe = []) {
  const path = suite.title && !suite.title.endsWith('.js') ? [...describe, suite.title] : describe;
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests) yield { spec, test, describe: path };
  }
  for (const child of suite.suites ?? []) yield* testsOf(child, path);
}

/** One run: what run.json says about it and the result of each test. */
function readRun(dir) {
  const meta = existsSync(join(dir, 'run.json')) ? readJson(join(dir, 'run.json')) : {};
  const results = new Map();
  const tests = new Map();
  const reports = {};
  const cases = readdirSync(dir).filter((name) => existsSync(join(dir, name, 'results.json')))
    .sort((a, b) => caseOrder(a) - caseOrder(b));
  for (const name of cases) {
    reports[name] = `${relative(output, join(dir, name, 'report'))}/index.html`;
    for (const file of readJson(join(dir, name, 'results.json')).suites) {
      for (const { spec, test, describe } of testsOf(file)) {
        const key = [name, file.file, ...describe, spec.title].join(' › ');
        const result = test.results.at(-1);
        tests.set(key, { case: name, file: file.file.replace(/\.spec\.js$/, ''), describe: describe.join(' › '), title: spec.title });
        results.set(key, {
          status: STATUS[test.status] ?? test.status,
          message: withoutColors(result?.error?.message ?? '').split('\n').slice(0, 12).join('\n'),
          duration: result?.duration ?? null,
          link: `${reports[name]}#?testId=${spec.id}`,
        });
      }
    }
  }
  return { name: basename(dir), label: meta.label ?? basename(dir), meta, results, tests, reports };
}

const runs = runDirs.map(readRun);
const letters = runs.map((_, index) => String.fromCharCode(65 + index));
const tests = new Map(runs.flatMap((run) => [...run.tests]));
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

// The page: lib/compare-page.html with the data
const data = {
  generated: new Date().toISOString(),
  cases: CASES,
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
    reports: run.reports,
  })),
  rows,
};
const template = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'compare-page.html'), 'utf8');
mkdirSync(output, { recursive: true });
// "<" escaped, so that no text of a test can end the script element
writeFileSync(join(output, 'index.html'), template.replace('/*DATA*/null', () => JSON.stringify(data).replace(/</g, '\\u003c')));
console.log(`Page: ${join(output, 'index.html')}`);
