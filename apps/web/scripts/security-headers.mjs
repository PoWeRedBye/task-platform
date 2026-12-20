// Builds the Cloudflare Pages `_headers` file for the static export.
// Kept free of I/O so it can be unit tested; scripts/write-headers.mjs writes it to out/_headers.

export const DEFAULT_API_URL = 'http://localhost:3000';

/**
 * @param {string | undefined} apiUrl NEXT_PUBLIC_API_URL used for the build
 * @param {string | undefined} [cognitoDomain] NEXT_PUBLIC_COGNITO_DOMAIN (token endpoint host)
 * @returns {string} contents of the `_headers` file
 */
export function buildHeadersFile(apiUrl, cognitoDomain) {
  const apiOrigin = new URL(apiUrl || DEFAULT_API_URL).origin;
  // The browser exchanges the sign-in code for tokens at <cognito domain>/oauth2/token.
  const peers = cognitoDomain ? [apiOrigin, new URL(cognitoDomain).origin] : [apiOrigin];

  const csp = [
    "default-src 'self'",
    // Next.js static export bootstraps React with inline <script> tags and a static site cannot
    // issue per-request nonces, so inline scripts must be allowed. No third-party scripts are.
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    // Network peers: the task API (Lambda Function URL) and Cognito's token endpoint.
    `connect-src 'self' ${peers.join(' ')}`,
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
