// Compares test runs of run-tests.sh: one line per test, one column per run.
//
//   node lib/compare-runs.mjs <output folder> <run folder> <run folder> [...]
//
// Reads results/<run>/<case>/results.json (JSON reporter of Playwright) and results/<run>/run.json, prints a
// summary and writes <output folder>/index.html. Differences come first; each result links to the test in
// the HTML report of its run.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

const [output, ...runDirs] = process.argv.slice(2);
if (!output || runDirs.length < 2) {
  console.error('Usage: node lib/compare-runs.mjs <output folder> <run folder> <run folder> [...]');
  process.exit(2);
}

const CASES = ['guards', 'admin-live', 'editor-workspace'];
const STATUS = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' };
const withoutColors = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** All tests of a JSON report, with the titles of their describe blocks. */
function* testsOf(suite, titles = []) {
  const path = suite.title && !suite.title.endsWith('.js') ? [...titles, suite.title] : titles;
  for (const spec of suite.specs ?? []) {
    for (const test of spec.tests) yield { spec, test, titles: [...path, spec.title] };
  }
  for (const child of suite.suites ?? []) yield* testsOf(child, path);
}

/** One run: what run.json says about it and the result of each test, by "case › file › titles". */
function readRun(dir) {
  const meta = existsSync(join(dir, 'run.json')) ? readJson(join(dir, 'run.json')) : {};
  const results = new Map();
  const cases = readdirSync(dir).filter((name) => existsSync(join(dir, name, 'results.json')))
    .sort((a, b) => CASES.indexOf(a) - CASES.indexOf(b));
  for (const name of cases) {
    const report = readJson(join(dir, name, 'results.json'));
    for (const file of report.suites) {
      for (const { spec, test, titles } of testsOf(file)) {
        const result = test.results.at(-1);
        const message = withoutColors(result?.error?.message ?? '').split('\n').slice(0, 8).join('\n');
        results.set([name, file.file, ...titles].join(' › '), {
          status: STATUS[test.status] ?? test.status,
          message,
          link: `${relative(output, join(dir, name, 'report'))}/index.html#?testId=${spec.id}`,
        });
      }
    }
  }
  return { dir, name: basename(dir), label: meta.label ?? basename(dir), meta, results };
}

const runs = runDirs.map(readRun);
const letters = runs.map((_, index) => String.fromCharCode(65 + index));
const keys = [...new Set(runs.flatMap((run) => [...run.results.keys()]))];
const rows = keys.map((key) => {
  const results = runs.map((run) => run.results.get(key) ?? { status: 'not run', message: '' });
  return { key, results, different: new Set(results.map((result) => result.status)).size > 1 };
});
const different = rows.filter((row) => row.different);

// Summary in the terminal
for (const [index, run] of runs.entries()) {
  const counts = Object.entries(Object.groupBy([...run.results.values()], (result) => result.status))
    .map(([status, list]) => `${list.length} ${status}`).join(', ');
  console.log(`${letters[index]} = ${run.label} (${run.name}): ${counts || 'no tests'}`);
}
console.log(`${rows.length} tests, ${rows.length - different.length} with the same result, ${different.length} different`);
if (runs.length === 2) {
  const only = (a, b) => different.filter((row) => row.results[a].status === 'passed' && row.results[b].status !== 'passed').length;
  console.log(`  passed only in A: ${only(0, 1)}, passed only in B: ${only(1, 0)}`);
}
for (const row of different.slice(0, 15)) {
  console.log(`  ${row.key}: ${row.results.map((result, index) => `${letters[index]} ${result.status}`).join(', ')}`);
}
if (different.length > 15) console.log(`  … ${different.length - 15} more on the page`);

// The page
const escape = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const runCard = (run, index) => `
  <div class="run">
    <h2>${letters[index]} · ${escape(run.label)}</h2>
    <dl>
      <dt>Run</dt><dd>${escape(run.name)}</dd>
      <dt>Core</dt><dd><code>${escape(run.meta.core ?? '?')}</code>${run.meta.state && run.meta.state !== run.label ? ` (${escape(run.meta.state)})` : ''}</dd>
      <dt>Mini site</dt><dd>${escape(run.meta.checksum ?? 'not built in this run')}</dd>
      <dt>Arguments</dt><dd><code>${escape(run.meta.arguments || '–')}</code></dd>
    </dl>
  </div>`;
const cell = (result) => `
      <td class="${result.status.replace(' ', '-')}">
        ${result.link ? `<a href="${escape(result.link)}">${escape(result.status)}</a>` : escape(result.status)}
        ${result.message ? `<details><summary>error</summary><pre>${escape(result.message)}</pre></details>` : ''}
      </td>`;
const row = ({ key, results, different: isDifferent }) => {
  const [testCase, file, ...titles] = key.split(' › ');
  return `
    <tr class="${isDifferent ? 'different' : 'same'}">
      <td><span class="muted">${escape(testCase)} › ${escape(file)} ›</span> ${escape(titles.join(' › '))}</td>${results.map(cell).join('')}
    </tr>`;
};

mkdirSync(output, { recursive: true });
writeFileSync(join(output, 'index.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Comparison of test runs</title>
<style>
  body { font: 14px/1.4 system-ui, sans-serif; margin: 2rem; color: #222; }
  .runs { display: flex; gap: 1rem; flex-wrap: wrap; }
  .run { border: 1px solid #ccc; border-radius: 6px; padding: 0 1rem; }
  .run h2 { font-size: 1.1rem; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: .2rem 1rem; }
  dt { color: #666; }
  dd { margin: 0; }
  .controls { margin: 1.5rem 0 .5rem; display: flex; gap: 1.5rem; align-items: center; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border-bottom: 1px solid #e3e3e3; padding: .3rem .6rem; text-align: left; vertical-align: top; }
  th { position: sticky; top: 0; background: #f6f6f6; }
  td:not(:first-child) { width: 9rem; }
  .muted { color: #888; }
  .passed { background: #e7f6ea; }
  .failed { background: #fbe4e4; }
  .flaky { background: #fff4d6; }
  .skipped, .not-run { background: #f0f0f0; color: #666; }
  tr.different td:first-child { font-weight: 600; }
  pre { white-space: pre-wrap; font-size: 12px; max-width: 40rem; }
  body.only-different tr.same { display: none; }
</style>
</head>
<body class="only-different">
<h1>Comparison of test runs</h1>
<div class="runs">${runs.map(runCard).join('')}</div>
<p>${rows.length} tests, ${rows.length - different.length} with the same result in all runs, <strong>${different.length} different</strong>.</p>
<div class="controls">
  <label><input type="checkbox" id="only" checked> only differences</label>
  <label>search <input type="search" id="search"></label>
</div>
<table>
  <thead><tr><th>Test</th>${runs.map((run, index) => `<th>${letters[index]} · ${escape(run.label)}</th>`).join('')}</tr></thead>
  <tbody>${[...different, ...rows.filter((r) => !r.different)].map(row).join('')}
  </tbody>
</table>
<script>
  document.getElementById('only').addEventListener('change', (event) => document.body.classList.toggle('only-different', event.target.checked));
  document.getElementById('search').addEventListener('input', (event) => {
    const text = event.target.value.toLowerCase();
    for (const tr of document.querySelectorAll('tbody tr')) tr.hidden = !tr.cells[0].textContent.toLowerCase().includes(text);
  });
</script>
</body>
</html>
`);
console.log(`Page: ${join(output, 'index.html')}`);
