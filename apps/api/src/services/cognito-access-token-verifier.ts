import { CognitoJwtVerifier } from 'aws-jwt-verify';
import {
  JwtBaseError,
  JwtInvalidClaimError,
  JwtInvalidSignatureAlgorithmError,
  JwtInvalidSignatureError,
  JwtParseError,
  JwtWithoutValidKidError,
  KidNotFoundInJwksError,
  WaitPeriodNotYetEndedJwkError,
} from 'aws-jwt-verify/error';

import {
  IdentityProviderUnavailableError,
  InvalidAccessTokenError,
} from '../common/errors/index.js';
import type { AppConfig } from '../env-config.js';
import type { AuthenticatedUser } from '../interfaces/index.js';
import { AccessTokenVerifier } from './access-token-verifier.js';

/**
 * Errors that mean "this token is not acceptable" (→ 401). Every other aws-jwt-verify error is a
 * problem on our side or Cognito's (JWKS download or content, configuration) and must not be
 * reported to the user as a bad token.
 */
const TOKEN_ERRORS = [
  JwtParseError,
  JwtInvalidSignatureError,
  JwtInvalidSignatureAlgorithmError,
  JwtInvalidClaimError,
  JwtWithoutValidKidError,
  KidNotFoundInJwksError,
  WaitPeriodNotYetEndedJwkError,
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
      if (TOKEN_ERRORS.some((type) => error instanceof type)) {
        throw new InvalidAccessTokenError({ cause: error });
      }
      if (error instanceof JwtBaseError)
        throw new IdentityProviderUnavailableError({ cause: error });
      throw error;
    }
  }
}
