// Settings of a test run, from the environment. run-tests.sh sets them.

const withoutSlash = (url) => url?.replace(/\/+$/, '');

export const backend = withoutSlash(process.env.BACKEND_URL);
export const site = withoutSlash(process.env.TOKEN_SITE_URL);
export const user = process.env.MINI_USER ?? 'admin';
export const password = process.env.MINI_PASSWORD ?? '#Password1';
// The workspace MINI_USER is in: 0 (live) or 9200
export const workspace = process.env.MINI_WORKSPACE ?? '0';

if (!backend || !site) {
  throw new Error('Set BACKEND_URL (host of the backend and of the cookie site) and TOKEN_SITE_URL (site on its own host).');
}
