// Addresses and password of the test instance, from the environment. lib/common.sh sets the addresses.

const withoutSlash = (url) => url?.replace(/\/+$/, '');

export const backend = withoutSlash(process.env.BACKEND_URL);
export const site = withoutSlash(process.env.TOKEN_SITE_URL);
export const password = process.env.MINI_PASSWORD ?? '#Password1';

if (!backend || !site) {
  throw new Error('Set BACKEND_URL (host of the backend and of the cookie site) and TOKEN_SITE_URL (site on its own host), e.g. with ". lib/common.sh".');
}
