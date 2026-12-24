/**
 * Port for reading a user's profile from the user pool. The services depend on this abstract
 * class (also the DI token), so tests swap in a fake and never call Cognito.
 */
export abstract class UserDirectory {
  /**
   * The caller's email address in lower case. Rejects with InvalidAccessTokenError when the pool
   * no longer accepts the token, ForbiddenError when the address is missing or unverified, and
   * IdentityProviderUnavailableError when the pool cannot be reached.
   */
  abstract verifiedEmail(accessToken: string): Promise<string>;
}
