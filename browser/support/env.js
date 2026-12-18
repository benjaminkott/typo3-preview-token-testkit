// Addresses and password of the test instance, from the environment. lib/common.sh sets the addresses.

const withoutSlash = (url) => url?.replace(/\/+$/, '');

export const backend = withoutSlash(process.env.BACKEND_URL);
export const site = withoutSlash(process.env.TOKEN_SITE_URL);

if (!backend || !site) {
  throw new Error('Set BACKEND_URL (host of the backend and of the cookie site) and TOKEN_SITE_URL (site on its own host), e.g. with ". lib/common.sh".');
}

// Hosts and settings of the instance (lib/common.sh, lib/variants/)
export const variant = process.env.VARIANT || 'default';
const crossSite = variant.startsWith('cross-site');
/** What the browser sends as Sec-Fetch-Site when the backend frames the token site. */
export const siteOfFrame = crossSite ? 'cross-site' : 'same-site';
/** The session cookie of the backend as the browser has to store it. A domain with a dot covers subdomains. */
export const backendCookie = {
  name: variant === 'cookie-name' ? 'kit_backend_session' : 'be_typo_user',
  sameSite: { 'cross-site-be-lax': 'Lax', 'cross-site-be-none': 'None' }[variant] ?? 'Strict',
  domain: (variant.startsWith('cookie-domain') ? '.' : '') + new URL(backend).host,
};

export const password = process.env.MINI_PASSWORD ?? '#Password1';
