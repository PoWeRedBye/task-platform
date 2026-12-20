import { CognitoJwtVerifier } from 'aws-jwt-verify';
import {
  FetchError,
  JwkInvalidKtyError,
  JwkInvalidUseError,
  JwkValidationError,
  JwksNotAvailableInCacheError,
  JwksValidationError,
  JwtBaseError,
} from 'aws-jwt-verify/error';

import {
  IdentityProviderUnavailableError,
  InvalidAccessTokenError,
} from '../common/errors/index.js';
import type { AppConfig } from '../env-config.js';
import type { AuthenticatedUser } from '../interfaces/index.js';
import { AccessTokenVerifier } from './access-token-verifier.js';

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
 * Verifies Cognito **access** tokens locally: signature against the pool's JWKS (downloaded once
 * per execution environment and cached), issuer, expiry, `token_use=access` and `client_id`.
 */
export class CognitoAccessTokenVerifier extends AccessTokenVerifier {
  private readonly verifier;

  constructor(config: Pick<AppConfig, 'COGNITO_USER_POOL_ID' | 'COGNITO_CLIENT_ID'>) {
    super();
    this.verifier = CognitoJwtVerifier.create({
      userPoolId: config.COGNITO_USER_POOL_ID,
      clientId: config.COGNITO_CLIENT_ID,
      tokenUse: 'access',
    });
  }

  async verify(token: string): Promise<AuthenticatedUser> {
    try {
      const payload = await this.verifier.verify(token);
      return { id: payload.sub };
    } catch (error) {
      if (KEY_SOURCE_ERRORS.some((type) => error instanceof type)) {
        throw new IdentityProviderUnavailableError({ cause: error });
      }
      if (error instanceof JwtBaseError) throw new InvalidAccessTokenError({ cause: error });
      throw error;
    }
  }
}
