import { InvalidAccessTokenError } from '../errors/index.js';
import type { AuthenticatedUser } from '../interfaces/index.js';
import { AccessTokenVerifier } from '../services/index.js';

/**
 * Token verifier for HTTP tests: `test.<id>` is a valid token for user <id>, anything else is
 * rejected like an invalid Cognito token. `failWith` simulates an unreachable JWKS endpoint.
 */
export class FakeAccessTokenVerifier extends AccessTokenVerifier {
  failWith: Error | undefined;

  verify(token: string): Promise<AuthenticatedUser> {
    if (this.failWith) return Promise.reject(this.failWith);
    const match = /^test\.(.+)$/.exec(token);
    if (!match?.[1]) return Promise.reject(new InvalidAccessTokenError());
    return Promise.resolve({ id: match[1] });
  }
}
