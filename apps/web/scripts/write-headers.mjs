// Runs after `next build`: writes out/_headers (Cloudflare Pages response headers).
import { writeFileSync } from 'node:fs';

import { buildHeadersFile } from './security-headers.mjs';

const target = new URL('../out/_headers', import.meta.url);
writeFileSync(
  target,
  buildHeadersFile(process.env.NEXT_PUBLIC_API_URL, process.env.NEXT_PUBLIC_COGNITO_DOMAIN),
);
console.log(`Wrote ${target.pathname}`);
