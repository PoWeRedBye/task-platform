/**
 * Serves the static export (out/) like a static host does, for the browser tests: response
 * headers from out/_headers (CSP and the other security headers), directory URLs with a trailing
 * slash, out/404.html with status 404.
 *   usage: node e2e/support/static-server.ts [port]
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';

interface HeaderRule {
  pattern: string;
  headers: [string, string][];
}

const root = join(import.meta.dirname, '..', '..', 'out');
const port = Number(process.argv[2] ?? 4173);

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

/** `_headers` format (as Cloudflare Pages and Netlify read it): a URL pattern line, then indented `Name: value` lines. */
function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (/^\s/.test(line)) {
      const colon = line.indexOf(':');
      rules.at(-1)?.headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
    } else {
      rules.push({ pattern: line.trim(), headers: [] });
    }
  }
  return rules;
}

function matches(pattern: string, path: string): boolean {
  return pattern.endsWith('*') ? path.startsWith(pattern.slice(0, -1)) : pattern === path;
}

const rules = parseHeaders(readFileSync(join(root, '_headers'), 'utf8'));

createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  for (const rule of rules) {
    if (matches(rule.pattern, path)) {
      for (const [name, value] of rule.headers) response.setHeader(name, value);
    }
  }

  const file = normalize(join(root, path.endsWith('/') ? `${path}index.html` : path));
  if (!file.startsWith(root + sep)) {
    response.writeHead(400).end();
    return;
  }
  if (existsSync(file) && statSync(file).isFile()) {
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    response.end(readFileSync(file));
    return;
  }
  if (existsSync(join(file, 'index.html'))) {
    response.writeHead(308, { location: `${path}/` }).end();
    return;
  }
  response.writeHead(404, { 'content-type': TYPES['.html'] });
  response.end(readFileSync(join(root, '404.html')));
}).listen(port, () => {
  console.log(`Serving ${root} on http://localhost:${String(port)}`);
});
