import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { FetchError, JwksNotAvailableInCacheError, JwtBaseError } from 'aws-jwt-verify/error';

import { IdentityProviderUnavailableError } from '../common/errors/identity-provider-unavailable.error.js';
import { InvalidAccessTokenError } from '../common/errors/invalid-access-token.error.js';
import type { AppConfig } from '../env-config.js';
import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface.js';
import { AccessTokenVerifier } from './access-token-verifier.js';

/** Minimal shape of aws-jwt-verify's verifier that this class relies on (eases testing). */
export interface JwtVerifier {
  verify(token: string): Promise<{ sub: string }>;
}

/**
 * Verifies Cognito **access** tokens locally: signature against the pool's JWKS (downloaded once
 * per execution environment and cached), issuer, expiry, `token_use=access` and `client_id`.
 */
export class CognitoAccessTokenVerifier extends AccessTokenVerifier {
  private readonly verifier: JwtVerifier;

  constructor(
    config: Pick<AppConfig, 'COGNITO_USER_POOL_ID' | 'COGNITO_CLIENT_ID'>,
    verifier?: JwtVerifier,
  ) {
    super();
    this.verifier =
      verifier ??
      CognitoJwtVerifier.create({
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
      if (error instanceof FetchError || error instanceof JwksNotAvailableInCacheError) {
        throw new IdentityProviderUnavailableError({ cause: error });
      }
      if (error instanceof JwtBaseError) throw new InvalidAccessTokenError({ cause: error });
      throw error;
    }
  }
}
