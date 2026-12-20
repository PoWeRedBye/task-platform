/** Raised when the token signing keys (Cognito JWKS) cannot be fetched. Mapped to HTTP 503. */
export class IdentityProviderUnavailableError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('Identity provider is unavailable', options);
    this.name = 'IdentityProviderUnavailableError';
  }
}
