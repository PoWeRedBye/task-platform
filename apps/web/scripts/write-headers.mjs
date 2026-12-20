// Runs after `next build`: writes out/_headers (Cloudflare Pages response headers), with the
// hashes of every inline script of the exported pages in the Content-Security-Policy.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

import { buildHeadersFile, inlineScriptHashes } from './security-headers.mjs';

const out = new URL('../out/', import.meta.url);
const pages = readdirSync(out, { recursive: true, encoding: 'utf8' }).filter((path) =>
  path.endsWith('.html'),
);
const hashes = pages.flatMap((page) =>
  inlineScriptHashes(readFileSync(new URL(page, out), 'utf8')),
);

const target = new URL('_headers', out);
writeFileSync(
  target,
  buildHeadersFile(process.env.NEXT_PUBLIC_API_URL, process.env.NEXT_PUBLIC_COGNITO_DOMAIN, hashes),
);
console.log(
  `Wrote ${target.pathname} (${pages.length} pages, ${new Set(hashes).size} inline script hashes)`,
);
