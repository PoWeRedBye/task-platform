export interface AuthConfig {
  /** Managed login base URL, e.g. https://task-platform-prod-auth.auth.eu-north-1.amazoncognito.com */
  domain: string;
  clientId: string;
  googleEnabled: boolean;
}

/**
 * Reads the build-time sign-in configuration; null when sign-in is not configured.
 * Next.js inlines NEXT_PUBLIC_* only for literal `process.env.NAME` reads, hence no loop.
 */
export function readAuthConfig(): AuthConfig | null {
  const domain = process.env.NEXT_PUBLIC_COGNITO_DOMAIN?.trim();
  const clientId = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID?.trim();
  if (!domain || !clientId) return null;
  return {
    domain: domain.endsWith('/') ? domain.slice(0, -1) : domain,
    clientId,
    googleEnabled: process.env.NEXT_PUBLIC_COGNITO_GOOGLE_ENABLED === 'true',
  };
}
