// Builds the `_headers` file (static host format) for the static export.
// Kept free of I/O so it can be unit tested; scripts/write-headers.mjs writes it to out/_headers.
import { createHash } from 'node:crypto';

const DEFAULT_API_URL = 'http://localhost:3000';
const DEFAULT_IDENTITY_URL = 'http://localhost:3002';

// Inline <script> elements: no src attribute. Next.js static export bootstraps React with them.
const INLINE_SCRIPT = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g;

/**
 * CSP source expressions ('sha256-…') for the inline scripts of one HTML page.
 * @param {string} html exported page
 * @returns {string[]}
 */
export function inlineScriptHashes(html) {
  return [...html.matchAll(INLINE_SCRIPT)]
    .map(([, body]) => body)
    .filter((body) => body.length > 0)
    .map((body) => `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
}

/**
 * @param {{ apiUrl?: string, identityUrl?: string, cognitoEndpoint?: string }} urls the
 *   NEXT_PUBLIC_API_URL, NEXT_PUBLIC_IDENTITY_URL and NEXT_PUBLIC_COGNITO_ENDPOINT of the build
 * @param {readonly string[]} scriptHashes hashes of every inline script in the export
 * @returns {string} contents of the `_headers` file
 */
export function buildHeadersFile({ apiUrl, identityUrl, cognitoEndpoint }, scriptHashes) {
  const peers = [
    new URL(apiUrl || DEFAULT_API_URL).origin,
    new URL(identityUrl || DEFAULT_IDENTITY_URL).origin,
    // The browser signs in, renews and signs out through the user pool API.
    ...(cognitoEndpoint ? [new URL(cognitoEndpoint).origin] : []),
  ];
  const hashes = [...new Set(scriptHashes)].sort();

  const csp = [
    "default-src 'self'",
    // A static site cannot issue per-request nonces, so the inline bootstrap scripts of the
    // export are allowed by their exact hashes (computed from out/ after `next build`).
    // No 'unsafe-inline' and no third-party scripts.
    ['script-src', "'self'", ...hashes].join(' '),
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    // Network peers: the task API, the identity service and the user pool API (cognito-local).
    `connect-src 'self' ${[...new Set(peers)].join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  return [
    '/*',
    `  Content-Security-Policy: ${csp}`,
    '  X-Frame-Options: DENY',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    '  Cross-Origin-Opener-Policy: same-origin',
    '',
    // Hashed build assets never change, so browsers may cache them for a year.
    '/_next/static/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '',
  ].join('\n');
}
