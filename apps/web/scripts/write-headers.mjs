// Runs after `next build`: writes out/_headers (response headers in the format static hosts read;
// the Playwright server applies it), with the hashes of every inline script of the exported pages
// in the Content-Security-Policy.
import nextEnv from '@next/env';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { buildHeadersFile, inlineScriptHashes } from './security-headers.mjs';

// Same env files and precedence as `next build` (.env.production.local, .env.local, ...; variables
// already set in the environment win), so the CSP allows exactly the URLs the bundle calls.
nextEnv.loadEnvConfig(fileURLToPath(new URL('..', import.meta.url)));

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
  buildHeadersFile(
    {
      apiUrl: process.env.NEXT_PUBLIC_API_URL,
      identityUrl: process.env.NEXT_PUBLIC_IDENTITY_URL,
      cognitoEndpoint: process.env.NEXT_PUBLIC_COGNITO_ENDPOINT,
    },
    hashes,
  ),
);
console.log(
  `Wrote ${target.pathname} (${pages.length} pages, ${new Set(hashes).size} inline script hashes)`,
);
