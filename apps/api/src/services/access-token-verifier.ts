import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface.js';

/**
 * Port for access token verification. The auth guard depends on this abstract class (also the
 * DI token), so tests can swap in a fake and never contact Cognito.
 */
export abstract class AccessTokenVerifier {
  /**
   * Resolves the caller of a valid token. Rejects with InvalidAccessTokenError for a bad token
   * and IdentityProviderUnavailableError when the signing keys cannot be loaded.
   */
  abstract verify(token: string): Promise<AuthenticatedUser>;
}
