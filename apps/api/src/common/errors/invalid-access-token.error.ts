/** The bearer token is malformed, expired, for another app client or not signed by the pool. */
export class InvalidAccessTokenError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('Invalid access token', options);
    this.name = 'InvalidAccessTokenError';
  }
}
