import { jest } from '@jest/globals';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import {
  CognitoJwtInvalidClientIdError,
  FetchError,
  JwksNotAvailableInCacheError,
  JwksValidationError,
  JwtExpiredError,
  JwtInvalidSignatureError,
  JwtParseError,
  KidNotFoundInJwksError,
  ParameterValidationError,
} from 'aws-jwt-verify/error';

import { TEST_ENV } from '../../test/support/test-env.js';
import {
  IdentityProviderUnavailableError,
  InvalidAccessTokenError,
} from '../common/errors/index.js';
import { CognitoAccessTokenVerifier } from './cognito-access-token-verifier.js';

/** Replaces the aws-jwt-verify verifier the class creates; returns its verify mock. */
function stubCognitoVerifier() {
  const verify = jest.fn<(token: string) => Promise<{ sub: string }>>();
  const create = jest
    .spyOn(CognitoJwtVerifier, 'create')
    .mockReturnValue({ verify } as unknown as ReturnType<typeof CognitoJwtVerifier.create>);
  return { verify, create, verifier: new CognitoAccessTokenVerifier(TEST_ENV) };
}

describe('CognitoAccessTokenVerifier', () => {
  it('verifies access tokens of the configured pool and client', () => {
    const { create } = stubCognitoVerifier();
    expect(create).toHaveBeenCalledWith({
      userPoolId: TEST_ENV.COGNITO_USER_POOL_ID,
      clientId: TEST_ENV.COGNITO_CLIENT_ID,
      tokenUse: 'access',
    });
  });

  it('returns the token subject as the user id', async () => {
    const { verify, verifier } = stubCognitoVerifier();
    verify.mockResolvedValue({ sub: 'abc-123' });

    await expect(verifier.verify('token')).resolves.toEqual({ id: 'abc-123' });
    expect(verify).toHaveBeenCalledWith('token');
  });

  it.each([
    ['expired', new JwtExpiredError('expired', 1, '2')],
    ['bad signature', new JwtInvalidSignatureError('bad signature')],
    ['malformed', new JwtParseError('not a JWT')],
    ['other client', new CognitoJwtInvalidClientIdError('wrong client', 'a', 'b')],
    ['unknown key id', new KidNotFoundInJwksError('kid not found')],
    ['issuer-less', new ParameterValidationError('issuer must be provided')],
  ])('maps a %s token to InvalidAccessTokenError', async (_label, error) => {
    const { verify, verifier } = stubCognitoVerifier();
    verify.mockRejectedValue(error);
    await expect(verifier.verify('token')).rejects.toBeInstanceOf(InvalidAccessTokenError);
  });

  it.each([
    ['JWKS download failure', new FetchError('https://cognito/jwks', 'timeout')],
    ['JWKS missing from cache', new JwksNotAvailableInCacheError('not cached')],
    ['malformed JWKS', new JwksValidationError('bad JWKS')],
  ])('maps a %s to IdentityProviderUnavailableError, not to a 401', async (_label, error) => {
    const { verify, verifier } = stubCognitoVerifier();
    verify.mockRejectedValue(error);
    await expect(verifier.verify('token')).rejects.toBeInstanceOf(IdentityProviderUnavailableError);
  });

  it('rethrows unexpected errors unchanged', async () => {
    const { verify, verifier } = stubCognitoVerifier();
    const error = new TypeError('bug');
    verify.mockRejectedValue(error);
    await expect(verifier.verify('token')).rejects.toBe(error);
  });

  it('rejects forged tokens with the real aws-jwt-verify verifier, without contacting Cognito', async () => {
    // Same token as the post-deploy e2e check: RS256 header, no issuer, fake signature.
    const verifier = new CognitoAccessTokenVerifier(TEST_ENV);
    await expect(
      verifier.verify('eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.forged'),
    ).rejects.toBeInstanceOf(InvalidAccessTokenError);
    await expect(verifier.verify('not-a-jwt')).rejects.toBeInstanceOf(InvalidAccessTokenError);
  });
});
