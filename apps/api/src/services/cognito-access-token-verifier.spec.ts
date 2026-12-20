import { jest } from '@jest/globals';
import {
  FetchError,
  JwksNotAvailableInCacheError,
  JwtExpiredError,
  JwtInvalidSignatureError,
} from 'aws-jwt-verify/error';

import { TEST_ENV } from '../../test/support/test-env.js';
import { IdentityProviderUnavailableError } from '../common/errors/identity-provider-unavailable.error.js';
import { InvalidAccessTokenError } from '../common/errors/invalid-access-token.error.js';
import { CognitoAccessTokenVerifier, type JwtVerifier } from './cognito-access-token-verifier.js';

function setup() {
  const verify = jest.fn<JwtVerifier['verify']>();
  return { verify, verifier: new CognitoAccessTokenVerifier(TEST_ENV, { verify }) };
}

describe('CognitoAccessTokenVerifier', () => {
  it('returns the token subject as the user id', async () => {
    const { verify, verifier } = setup();
    verify.mockResolvedValue({ sub: 'abc-123' });

    await expect(verifier.verify('token')).resolves.toEqual({ id: 'abc-123' });
    expect(verify).toHaveBeenCalledWith('token');
  });

  it.each([
    ['expired', new JwtExpiredError('expired', 1, '2')],
    ['bad signature', new JwtInvalidSignatureError('bad signature')],
  ])('maps a %s token to InvalidAccessTokenError', async (_label, error) => {
    const { verify, verifier } = setup();
    verify.mockRejectedValue(error);
    await expect(verifier.verify('token')).rejects.toBeInstanceOf(InvalidAccessTokenError);
  });

  it.each([
    ['JWKS download failure', new FetchError('https://cognito/jwks', 'timeout')],
    ['JWKS missing from cache', new JwksNotAvailableInCacheError('not cached')],
  ])('maps a %s to IdentityProviderUnavailableError', async (_label, error) => {
    const { verify, verifier } = setup();
    verify.mockRejectedValue(error);
    await expect(verifier.verify('token')).rejects.toBeInstanceOf(IdentityProviderUnavailableError);
  });

  it('rethrows unexpected errors unchanged', async () => {
    const { verify, verifier } = setup();
    const error = new TypeError('bug');
    verify.mockRejectedValue(error);
    await expect(verifier.verify('token')).rejects.toBe(error);
  });

  it('builds a real aws-jwt-verify verifier from the config by default', () => {
    expect(() => new CognitoAccessTokenVerifier(TEST_ENV)).not.toThrow();
  });
});
