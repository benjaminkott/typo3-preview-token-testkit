// Serves the folder results/ on http://127.0.0.1:<port>/, for the comparison pages and the HTML reports
// of Playwright (their traces need http, not file://).
//
//   node lib/serve.mjs <folder> [port]
import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';

const [root, port = '9400'] = process.argv.slice(2);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.webm': 'video/webm',
  '.zip': 'application/zip', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8', '.woff2': 'font/woff2',
};

createServer((request, response) => {
  const path = normalize(join(root, decodeURIComponent(new URL(request.url, 'http://x').pathname)));
  if (!path.startsWith(normalize(root + sep)) && path !== normalize(root)) {
    response.writeHead(403).end();
    return;
  }
  if (!existsSync(path)) {
    response.writeHead(404).end('not found');
    return;
  }
  if (statSync(path).isDirectory()) {
    if (existsSync(join(path, 'index.html'))) {
      response.writeHead(302, { Location: `${request.url.replace(/\/?$/, '/')}index.html` }).end();
      return;
    }
    const entries = readdirSync(path).sort().reverse();
    const base = request.url.replace(/\/?$/, '/');
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      .end(`<!doctype html><title>${base}</title><h1>${base}</h1><ul>${entries.map((e) => `<li><a href="${base}${e}">${e}</a></li>`).join('')}</ul>`);
    return;
  }
  response.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' });
  createReadStream(path).pipe(response);
}).listen(Number(port), '127.0.0.1', () => {
  console.log(`Serving ${root} on http://127.0.0.1:${port}/ (Ctrl+C ends it)`);
});
