// Runs one probe against a TYPO3 instance with the mini site: node run.mjs guards|compare|interaction
// Exit code 1 if a check failed or the two previews differ.
import { chromium } from 'playwright';

const name = process.argv[2];
if (!['guards', 'compare', 'interaction'].includes(name)) {
  console.error('Usage: node run.mjs guards|compare|interaction');
  process.exit(2);
}
const env = process.env;
const trim = (value) => value?.replace(/\/+$/, '');
const cfg = {
  backend: trim(env.BACKEND_URL),
  site: trim(env.TOKEN_SITE_URL),
  user: env.MINI_USER ?? 'mini-admin',
  password: env.MINI_PASSWORD ?? 'Mini-Test-2026!',
  only: env.ONLY ? env.ONLY.split(',').map((section) => section.trim()) : null,
  part: env.PART ? env.PART.split(',').map(Number) : null,
};
if (!cfg.backend || !cfg.site) {
  console.error('Set BACKEND_URL (host of the backend, also the cookie site) and TOKEN_SITE_URL (site on its own host).');
  process.exit(2);
}
const probe = (await import(`./probes/${name}.js`)).default;
const browser = await chromium.launch({ headless: !env.HEADED });
const context = await browser.newContext({ ignoreHTTPSErrors: true });
let result;
try {
  result = await probe(await context.newPage(), cfg);
} finally {
  await browser.close();
}
console.log(result);
process.exit(/\bFAIL|FAILED|DIFFERENT|^LOGIN FAILED/m.test(result) ? 1 : 0);
