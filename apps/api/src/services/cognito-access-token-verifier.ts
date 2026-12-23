import { JwtVerifier } from 'aws-jwt-verify';
import {
  FetchError,
  JwkInvalidKtyError,
  JwkInvalidUseError,
  JwkValidationError,
  JwksNotAvailableInCacheError,
  JwksValidationError,
  JwtBaseError,
} from 'aws-jwt-verify/error';
import { SimpleJwksCache } from 'aws-jwt-verify/jwk';

import {
  IdentityProviderUnavailableError,
  InvalidAccessTokenError,
} from '../common/errors/index.js';
import type { AppConfig } from '../env-config.js';
import type { AuthenticatedUser } from '../interfaces/index.js';
import { AccessTokenVerifier } from './access-token-verifier.js';
import { JwksFetcher } from './jwks-fetcher.js';

/**
 * Failures to obtain or use Cognito's signing keys (→ 503): a problem on our side or Cognito's,
 * never reported to users as a bad token. Every other aws-jwt-verify error is about the token
 * itself (malformed, missing or wrong claims, bad signature, unknown key id) → 401. The
 * verifier's own parameters come from config that is validated at startup.
 */
const KEY_SOURCE_ERRORS = [
  FetchError,
  JwksNotAvailableInCacheError,
  JwksValidationError,
  JwkValidationError,
  JwkInvalidUseError,
  JwkInvalidKtyError,
];

/**
 * Verifies Cognito **access** tokens in the process: signature against the issuer's JWKS
 * (downloaded once and cached), issuer, expiry, `token_use=access` and `client_id`. Works with
 * any Cognito-compatible issuer: cognito-local in development, a real user pool otherwise.
 */
export class CognitoAccessTokenVerifier extends AccessTokenVerifier {
  private readonly verifier;

  constructor(config: Pick<AppConfig, 'COGNITO_ISSUER' | 'COGNITO_CLIENT_ID'>) {
    super();
    this.verifier = JwtVerifier.create(
      {
        issuer: config.COGNITO_ISSUER,
        jwksUri: `${config.COGNITO_ISSUER}/.well-known/jwks.json`,
        // Cognito access tokens have no `aud`; the app client is in `client_id` instead.
        audience: null,
        customJwtCheck: ({ payload }) => {
          if (payload.token_use !== 'access' || payload.client_id !== config.COGNITO_CLIENT_ID) {
            throw new InvalidAccessTokenError();
          }
        },
      },
      // Downloads the keys with fetch, which also speaks plain HTTP (cognito-local).
      { jwksCache: new SimpleJwksCache({ fetcher: new JwksFetcher() }) },
    );
  }

  async verify(token: string): Promise<AuthenticatedUser> {
    try {
      const { sub } = await this.verifier.verify(token);
      // The subject is the user id: a token without one identifies nobody.
      if (!sub) throw new InvalidAccessTokenError();
      return { id: sub };
    } catch (error) {
      if (error instanceof InvalidAccessTokenError) throw error;
      if (KEY_SOURCE_ERRORS.some((type) => error instanceof type)) {
        throw new IdentityProviderUnavailableError({ cause: error });
      }
      if (error instanceof JwtBaseError) throw new InvalidAccessTokenError({ cause: error });
      throw error;
    }
  }
}
