// Playwright reporter: writes the result of each test to a JSON file, for ./run-tests.sh compare.
// The id is the one of the HTML report, so the comparison can link to each test there.
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';

const withoutColors = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');
const STATUS = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' };

export default class TestListReporter {
  constructor({ outputFile }) {
    this.outputFile = outputFile;
  }

  onBegin(config, suite) {
    this.suite = suite;
  }

  onEnd() {
    const tests = this.suite.allTests().map((test) => {
      // ['', project, file, ...describe blocks, title]
      const [, project, file, ...titles] = test.titlePath();
      const result = test.results.at(-1);
      return {
        id: test.id,
        project,
        file: basename(file).replace(/\.spec\.js$/, ''),
        describe: titles.slice(0, -1).join(' › '),
        title: test.title,
        status: STATUS[test.outcome()] ?? test.outcome(),
        message: withoutColors(result?.error?.message ?? '').split('\n').slice(0, 12).join('\n'),
        duration: result?.duration ?? null,
      };
    });
    mkdirSync(dirname(this.outputFile), { recursive: true });
    writeFileSync(this.outputFile, `${JSON.stringify(tests, null, 1)}\n`);
  }
}
