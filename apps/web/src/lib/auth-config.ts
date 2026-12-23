export interface AuthConfig {
  /** User pool API endpoint, e.g. http://localhost:9229 (cognito-local). */
  endpoint: string;
  clientId: string;
}

/**
 * Reads the build-time sign-in configuration; null when sign-in is not configured.
 * Next.js inlines NEXT_PUBLIC_* only for literal `process.env.NAME` reads, hence no loop.
 */
export function readAuthConfig(): AuthConfig | null {
  const endpoint = process.env.NEXT_PUBLIC_COGNITO_ENDPOINT?.trim();
  const clientId = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID?.trim();
  if (!endpoint || !clientId) return null;
  return { endpoint: endpoint.endsWith('/') ? endpoint.slice(0, -1) : endpoint, clientId };
}
