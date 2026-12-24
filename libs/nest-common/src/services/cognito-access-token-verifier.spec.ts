import { jest } from '@jest/globals';
import { JwtVerifier } from 'aws-jwt-verify';
import {
  FetchError,
  JwksNotAvailableInCacheError,
  JwksValidationError,
  JwtExpiredError,
  JwtInvalidSignatureError,
  JwtParseError,
  KidNotFoundInJwksError,
  ParameterValidationError,
} from 'aws-jwt-verify/error';
import type { Jwk } from 'aws-jwt-verify/jwk';
import { createSign, generateKeyPairSync } from 'node:crypto';

import { IdentityProviderUnavailableError, InvalidAccessTokenError } from '../errors/index.js';
import { CognitoAccessTokenVerifier } from './cognito-access-token-verifier.js';

const TEST_ENV = {
  COGNITO_ISSUER: 'http://localhost:9229/local_testpool',
  COGNITO_CLIENT_ID: 'testclient0123456789',
};

/** Replaces the aws-jwt-verify verifier the class creates; returns its verify mock. */
function stubVerifier() {
  const verify = jest.fn<(token: string) => Promise<{ sub: string }>>();
  jest
    .spyOn(JwtVerifier, 'create')
    .mockReturnValue({ verify } as unknown as ReturnType<typeof JwtVerifier.create>);
  return { verify, verifier: new CognitoAccessTokenVerifier(TEST_ENV) };
}

// A real key pair: tokens are signed here and the verifier gets the public key as its cached
// JWKS (instead of downloading it), so the real aws-jwt-verify checks run without a network.
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = {
  ...publicKey.export({ format: 'jwk' }),
  kid: 'test-key',
  alg: 'RS256',
  use: 'sig',
} as Jwk;

function base64Url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signToken(overrides: Record<string, unknown> = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url({ alg: 'RS256', typ: 'JWT', kid: 'test-key' });
  const payload = base64Url({
    sub: 'user-sub-1',
    iss: TEST_ENV.COGNITO_ISSUER,
    token_use: 'access',
    client_id: TEST_ENV.COGNITO_CLIENT_ID,
    iat: now,
    exp: now + 3600,
    ...overrides,
  });
  const signature = createSign('RSA-SHA256').update(`${header}.${payload}`).sign(privateKey);
  return `${header}.${payload}.${signature.toString('base64url')}`;
}

/** The real verifier, with the test key preloaded as the issuer's JWKS. */
function realVerifier() {
  const create = JwtVerifier.create.bind(JwtVerifier);
  jest.spyOn(JwtVerifier, 'create').mockImplementation((...args) => {
    const verifier = create(...args);
    verifier.cacheJwks({ keys: [jwk] }, TEST_ENV.COGNITO_ISSUER);
    return verifier;
  });
  return { verifier: new CognitoAccessTokenVerifier(TEST_ENV) };
}

describe('CognitoAccessTokenVerifier', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("downloads the issuer's JWKS from <issuer>/.well-known/jwks.json, also over plain HTTP", async () => {
    const realFetch = globalThis.fetch;
    const fetchMock = jest.fn<typeof fetch>(() =>
      Promise.resolve(new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })),
    );
    globalThis.fetch = fetchMock;
    try {
      const verifier = new CognitoAccessTokenVerifier(TEST_ENV);

      await expect(verifier.verify(signToken())).resolves.toEqual({ id: 'user-sub-1' });
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:9229/local_testpool/.well-known/jwks.json',
        expect.anything(),
      );
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('reports an unreachable JWKS as the identity provider being unavailable', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = jest.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed')));
    try {
      const verifier = new CognitoAccessTokenVerifier(TEST_ENV);

      await expect(verifier.verify(signToken())).rejects.toBeInstanceOf(
        IdentityProviderUnavailableError,
      );
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('accepts a valid access token of the configured issuer and client', async () => {
    const { verifier } = realVerifier();
    await expect(verifier.verify(signToken())).resolves.toEqual({ id: 'user-sub-1' });
  });

  it.each([
    ['an ID token', { token_use: 'id' }],
    ['a token of another app client', { client_id: 'otherclient' }],
    ['a token of another issuer', { iss: 'http://localhost:9229/local_other' }],
    ['an expired token', { exp: Math.floor(Date.now() / 1000) - 60 }],
    ['a token without a subject', { sub: undefined }],
  ])('rejects %s with InvalidAccessTokenError', async (_case, claims) => {
    const { verifier } = realVerifier();
    await expect(verifier.verify(signToken(claims))).rejects.toBeInstanceOf(
      InvalidAccessTokenError,
    );
  });

  it('rejects a token signed with another key', async () => {
    const { verifier } = realVerifier();
    const [header, payload] = signToken().split('.');
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    const signature = createSign('RSA-SHA256').update(`${header}.${payload}`).sign(other);
    await expect(
      verifier.verify(`${header}.${payload}.${signature.toString('base64url')}`),
    ).rejects.toBeInstanceOf(InvalidAccessTokenError);
  });

  it('returns the token subject as the user id', async () => {
    const { verify, verifier } = stubVerifier();
    verify.mockResolvedValue({ sub: 'abc-123' });

    await expect(verifier.verify('token')).resolves.toEqual({ id: 'abc-123' });
    expect(verify).toHaveBeenCalledWith('token');
  });

  it.each([
    ['expired', new JwtExpiredError('expired', 1, '2')],
    ['bad signature', new JwtInvalidSignatureError('bad signature')],
    ['malformed', new JwtParseError('not a JWT')],
    ['unknown key id', new KidNotFoundInJwksError('kid not found')],
    ['issuer-less', new ParameterValidationError('issuer must be provided')],
  ])('maps a %s token to InvalidAccessTokenError', async (_label, error) => {
    const { verify, verifier } = stubVerifier();
    verify.mockRejectedValue(error);
    await expect(verifier.verify('token')).rejects.toBeInstanceOf(InvalidAccessTokenError);
  });

  it.each([
    ['JWKS download failure', new FetchError('https://cognito/jwks', 'timeout')],
    ['JWKS missing from cache', new JwksNotAvailableInCacheError('not cached')],
    ['malformed JWKS', new JwksValidationError('bad JWKS')],
  ])('maps a %s to IdentityProviderUnavailableError, not to a 401', async (_label, error) => {
    const { verify, verifier } = stubVerifier();
    verify.mockRejectedValue(error);
    await expect(verifier.verify('token')).rejects.toBeInstanceOf(IdentityProviderUnavailableError);
  });

  it('rethrows unexpected errors unchanged', async () => {
    const { verify, verifier } = stubVerifier();
    const error = new TypeError('bug');
    verify.mockRejectedValue(error);
    await expect(verifier.verify('token')).rejects.toBe(error);
  });

  it('rejects forged tokens with the real aws-jwt-verify verifier, without contacting Cognito', async () => {
    // RS256 header, no issuer, fake signature: rejected before any key is fetched.
    const verifier = new CognitoAccessTokenVerifier(TEST_ENV);
    await expect(
      verifier.verify('eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.forged'),
    ).rejects.toBeInstanceOf(InvalidAccessTokenError);
    await expect(verifier.verify('not-a-jwt')).rejects.toBeInstanceOf(InvalidAccessTokenError);
  });
});
