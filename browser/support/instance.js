// Changes of the test instance for a test, without an effect on the tests that run at the same time.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/**
 * The cookie with settings for single requests, by their names in lib/request-settings.php. Only the requests that
 * send it have the settings, so there is nothing to restore.
 */
export const requestSettings = (...names) => `kit_settings=${names.join('.')}`;

/** Every request of the browser context to these addresses has the settings. */
export const useSettings = (context, addresses, ...names) => context.addCookies(addresses.map((address) => ({
  name: 'kit_settings', value: names.join('.'), url: address, secure: true, sameSite: 'None',
})));

/** Runs SQL in the database of the instance and returns the rows as lists of strings. */
export async function sql(statement) {
  // The tests run in the web container of DDEV, whose client knows the database
  const { stdout } = await promisify(execFile)('mysql', ['--batch', '--skip-column-names', '-e', statement, 'db']);
  return stdout.split('\n').filter(Boolean).map((line) => line.split('\t'));
}
