// Playwright reporter: writes the result of each test to a JSON file, for make compare and the comparison page.
// The id is the one of the HTML report, so the comparison can link to each test there. The file is written at
// the start, with each test "queued", and again while the tests run ("running", then the result), so the
// comparison page shows a run live. "finished" is set at the end.
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';

const withoutColors = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');
const texts = (annotations, type) => [...new Set(annotations.filter((annotation) => annotation.type === type).map((annotation) => annotation.description))].join(' ');
const STATUS = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' };
// At most one write per second while the tests run
const WRITE_EVERY = 1000;

export default class TestListReporter {
  constructor({ outputFile }) {
    this.outputFile = outputFile;
    this.running = new Set();
    this.timer = null;
  }

  onBegin(config, suite) {
    this.suite = suite;
    this.started = new Date().toISOString();
    this.write(false);
  }

  onTestBegin(test) {
    this.running.add(test.id);
    this.schedule();
  }

  onTestEnd(test) {
    this.running.delete(test.id);
    this.schedule();
  }

  onEnd() {
    clearTimeout(this.timer);
    this.write(true);
  }

  schedule() {
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.write(false);
    }, WRITE_EVERY);
  }

  status(test) {
    if (test.results.length > 0 && !this.running.has(test.id)) return STATUS[test.outcome()] ?? test.outcome();
    return this.running.has(test.id) ? 'running' : 'queued';
  }

  write(finished) {
    const tests = this.suite.allTests().map((test) => {
      // ['', project, file, ...describe blocks, title]
      const [, project, file, ...titles] = test.titlePath();
      const result = this.running.has(test.id) ? null : test.results.at(-1);
      return {
        id: test.id,
        project,
        file: basename(file).replace(/\.spec\.js$/, ''),
        describe: titles.slice(0, -1).join(' › '),
        title: test.title,
        // At the end, a test that never ran is "skipped", as Playwright reports it
        status: finished && !result ? 'skipped' : this.status(test),
        message: withoutColors(result?.error?.message ?? '').split('\n').slice(0, 12).join('\n'),
        // What the describe blocks are about and what the test checks (fixtures.js: about(), checks())
        about: texts(test.annotations, 'about'),
        checks: texts(test.annotations, 'checks'),
        // The way through the backend (support/ways.js): the one of the test, else the one of its describe block
        way: test.annotations.filter((annotation) => annotation.type === 'way').at(-1)?.description ?? '',
        // What the test found, from annotations of the type "result"
        note: texts(result?.annotations ?? test.annotations, 'result'),
        duration: result?.duration ?? null,
      };
    });
    mkdirSync(dirname(this.outputFile), { recursive: true });
    // Written to another file first, so the page never reads half a file
    const temporary = `${this.outputFile}.part`;
    writeFileSync(temporary, `${JSON.stringify(tests, null, 1)}\n`);
    renameSync(temporary, this.outputFile);
    writeFileSync(`${dirname(this.outputFile)}/progress.json`,
      `${JSON.stringify({ started: this.started, updated: new Date().toISOString(), finished })}\n`);
  }
}
