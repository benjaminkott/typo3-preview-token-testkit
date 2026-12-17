// The summary of make compare: one line per run, the different tests and the counts per backend way, then the
// address of the comparison page for these runs. The page (lib/compare/index.html) builds the same comparison
// in the browser, with lib/compare/data.js.
//
//   node lib/compare-runs.mjs <address of the results host> <run folder> <run folder> [...]
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { WAYS } from '../browser/support/ways.js';
import { buildComparison, differs } from './compare/data.js';

const [address, ...runDirs] = process.argv.slice(2);
if (!address || runDirs.length < 2) {
  console.error('Usage: node lib/compare-runs.mjs <address of the results host> <run folder> <run folder> [...]');
  process.exit(2);
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const runs = runDirs.map((dir) => {
  if (!existsSync(join(dir, 'tests.json'))) {
    console.error(`${dir} has no tests.json; runs before the Playwright projects cannot be compared.`);
    process.exit(2);
  }
  const name = basename(dir);
  const meta = existsSync(join(dir, 'run.json')) ? readJson(join(dir, 'run.json')) : {};
  return { name, meta, tests: readJson(join(dir, 'tests.json')), report: `/${name}/report/index.html` };
});
const { runs: compared, rows } = buildComparison(runs);
const different = rows.filter(differs);

for (const run of compared) {
  const counts = Object.entries(run.counts).filter(([, n]) => n > 0).map(([status, n]) => `${n} ${status}`);
  console.log(`${run.letter} = ${run.label} (${run.name}): ${counts.join(', ') || 'no tests'}`);
}
console.log(`${rows.length} tests, ${rows.length - different.length} with the same result, ${different.length} different`);
if (compared.length === 2) {
  const only = (a, b) => different.filter((row) => row.results[a].status === 'passed' && row.results[b].status !== 'passed').length;
  console.log(`  passed only in A: ${only(0, 1)}, passed only in B: ${only(1, 0)}`);
}
for (const row of different.slice(0, 10)) {
  const statuses = row.results.map((result, index) => `${compared[index].letter} ${result.status}`).join(', ');
  console.log(`  ${row.case} › ${row.describe ? `${row.describe} › ` : ''}${row.title}: ${statuses}`);
}
if (different.length > 10) console.log(`  … ${different.length - 10} more on the page`);

console.log('Backend ways:');
for (const [way, { title }] of [...Object.entries(WAYS), ['', { title: 'no way named (runs before the ways)' }]]) {
  const inWay = rows.filter((row) => row.way === way);
  if (inWay.length === 0) continue;
  const passed = compared.map((run, index) => `${run.letter} ${inWay.filter((row) => row.results[index].status === 'passed').length}/${inWay.length}`);
  console.log(`  ${title}: ${passed.join(', ')}`);
}
console.log(`Page: ${address}/ (one run of all tests per scenario)`);
