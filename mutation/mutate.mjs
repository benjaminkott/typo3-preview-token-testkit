// Removes each guard of the chain in copies of a TYPO3 core checkout and runs the tests that belong to it.
// A guard is covered when a test fails without it.
//
//   node mutation/mutate.mjs php <copy> [<copy> ...] [--only=<text>[,<text> ...]]
//   node mutation/mutate.mjs js <copy> [<copy> ...] [--only=<text>[,<text> ...]]
//
// The copies need vendor/ (php) and Build/node_modules (js); mutation/run.sh makes them. The checkout itself
// is never touched. Each copy runs one mutation at a time, so more copies run in parallel. --only runs the
// mutations with one of the texts in their name. RUNTESTS_ARGS passes options to runTests.sh, e.g. "-b docker".
//
// One line per mutation: CAUGHT (a test failed, the first one is named), SURVIVED (no test failed: a gap),
// CRASH (the tests did not run), NO BUILD or NOT APPLIED (the code changed and the mutation needs an update).
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as php from './mutations-php.mjs';
import * as js from './mutations-js.mjs';

const [kind, ...args] = process.argv.slice(2);
const copies = args.filter((arg) => !arg.startsWith('--only='));
const only = args.filter((arg) => arg.startsWith('--only='))
  .flatMap((arg) => arg.slice('--only='.length).split(','))
  .map((text) => text.trim())
  .filter(Boolean);
if (!['php', 'js'].includes(kind) || copies.length === 0) {
  console.error('Usage: node mutation/mutate.mjs php|js <copy> [<copy> ...] [--only=<text>[,<text> ...]]');
  process.exit(2);
}

/** Runs Build/Scripts/runTests.sh of a copy and returns its output without colours. */
function runTests(copy, ...testArgs) {
  const options = (process.env.RUNTESTS_ARGS ?? '').split(/\s+/).filter(Boolean);
  return new Promise((resolve, reject) => {
    const child = spawn('./Build/Scripts/runTests.sh', [...options, ...testArgs], {
      cwd: copy,
      env: { ...process.env, CI: 'true' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks = [];
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    child.on('error', reject);
    child.on('close', () => resolve(Buffer.concat(chunks).toString().replace(/\x1b\[[0-9;]*m/g, '')));
  });
}

const countMatches = (text, from) => (from instanceof RegExp ? (text.match(from) ?? []).length : text.split(from).length - 1);
// A function as replacement, so that a "$" in PHP code is not read as a pattern
const replace = (text, from, to) => (from instanceof RegExp ? text.replace(from, () => to) : text.replaceAll(from, () => to));

/**
 * Changes the file of the mutation in the copy, runs test(), and restores the file.
 * Returns the line of the result, or NOT APPLIED if `from` does not fit the code.
 */
async function withMutation(copy, mutation, test) {
  const path = join(copy, mutation.file);
  const original = await readFile(path, 'utf8').catch(() => null);
  if (original === null) return ['NOT APPLIED', mutation.name, 'file not found'];
  const matches = countMatches(original, mutation.from);
  if (matches === 0 || (matches > 1 && !mutation.all)) return ['NOT APPLIED', mutation.name, `${matches} matches`];
  await writeFile(path, replace(original, mutation.from, mutation.to));
  try {
    return await test();
  } finally {
    await writeFile(path, original);
  }
}

/** PHP: runs the test sets of the mutation one after the other, until one fails. */
const testPhp = (copy, mutation) => withMutation(copy, mutation, async () => {
  for (const set of mutation.tests.split(' ')) {
    const { suite, paths } = php.TEST_SETS[set];
    const database = suite === 'functional' ? ['-d', 'sqlite'] : [];
    const output = await runTests(copy, '-s', suite, ...database, ...paths);
    if (output.includes('SUCCESS')) continue;
    const failed = [...output.matchAll(/^\d+\) (\S+)/gm)].map((match) => match[1]);
    if (failed.length === 0) return ['CRASH', mutation.name, output.slice(-300).replaceAll('\n', ' ')];
    return ['CAUGHT', mutation.name, `${failed.length} tests, first: ${failed[0].split('\\').pop()}`];
  }
  return ['SURVIVED', mutation.name, mutation.tests];
});

/** TypeScript: builds, because the tests load the compiled files, then runs the JavaScript tests. */
const testJs = (copy, mutation) => withMutation(copy, mutation, async () => {
  const build = await runTests(copy, '-s', 'build');
  if (!build.includes('SUCCESS')) return ['NO BUILD', mutation.name, (build.match(/error TS.*/) ?? [build.slice(-200)])[0]];
  const output = await runTests(copy, '-s', 'unitJavascript');
  const counts = [...output.matchAll(/\d+ passed, \d+ failed/g)].at(-1)?.[0] ?? 'no result';
  const failed = [...output.matchAll(/𐄂 (.*)/gu)].map((match) => match[1]).slice(0, 2).join('; ');
  return [output.includes('SUCCESS') ? 'SURVIVED' : 'CAUGHT', mutation.name, counts, failed];
});

const { MUTATIONS } = kind === 'php' ? php : js;
const test = kind === 'php' ? testPhp : testJs;
const queue = MUTATIONS.filter((mutation) => only.length === 0 || only.some((text) => mutation.name.includes(text)));
const verdicts = [];
const usedCopies = new Set();

await Promise.all(copies.map(async (copy) => {
  while (queue.length > 0) {
    const mutation = queue.shift();
    usedCopies.add(copy);
    const result = await test(copy, mutation);
    verdicts.push(result[0]);
    console.log(result.join(' | '));
  }
}));

if (kind === 'js') {
  // The copies are built from the restored sources again, in case they are kept
  for (const copy of usedCopies) {
    console.log(`Restored ${copy}, built again: ${(await runTests(copy, '-s', 'build')).includes('SUCCESS')}`);
  }
}
const counts = Object.entries(Object.groupBy(verdicts, (verdict) => verdict)).map(([verdict, list]) => `${list.length} ${verdict}`);
console.log(`Summary ${kind}: ${counts.join(', ') || 'no mutation'}`);
process.exit(verdicts.every((verdict) => verdict === 'CAUGHT') ? 0 : 1);
