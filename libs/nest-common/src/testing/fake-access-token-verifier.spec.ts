import { IdentityProviderUnavailableError, InvalidAccessTokenError } from '../errors/index.js';
import { FakeAccessTokenVerifier } from './fake-access-token-verifier.js';

describe('FakeAccessTokenVerifier', () => {
  it('accepts test.<id> as user <id>', async () => {
    await expect(new FakeAccessTokenVerifier().verify('test.user-1')).resolves.toEqual({
      id: 'user-1',
    });
  });

  it.each(['test.', 'user-1', ''])('rejects %j as an invalid token', async (token) => {
    await expect(new FakeAccessTokenVerifier().verify(token)).rejects.toBeInstanceOf(
      InvalidAccessTokenError,
    );
  });

  it('fails with the configured error', async () => {
    const verifier = new FakeAccessTokenVerifier();
    verifier.failWith = new IdentityProviderUnavailableError();
    await expect(verifier.verify('test.user-1')).rejects.toBe(verifier.failWith);
  });
});
