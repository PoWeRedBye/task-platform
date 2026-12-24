import { jest } from '@jest/globals';

import {
  ForbiddenError,
  IdentityProviderUnavailableError,
  InvalidAccessTokenError,
} from '@task-platform/nest-common';

import { CognitoUserDirectory } from './cognito-user-directory.js';

const config = {
  COGNITO_ISSUER: 'http://localhost:9229/local_testpool',
  COGNITO_CLIENT_ID: 'testclient',
};

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/x-amz-json-1.1' },
  });
}

function stubFetch(response: Response | Error) {
  return jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(() =>
      response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
    );
}

const attributes = (values: Record<string, string>) => ({
  Username: 'user-1',
  UserAttributes: Object.entries(values).map(([Name, Value]) => ({ Name, Value })),
});

describe('CognitoUserDirectory', () => {
  it('calls GetUser on the pool endpoint with the caller’s token', async () => {
    const fetch = stubFetch(reply(200, attributes({ email: 'Me@Example.Test' })));

    await expect(new CognitoUserDirectory(config).verifiedEmail('a.b.c')).resolves.toBe(
      'me@example.test',
    );

    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('http://localhost:9229/');
    expect(init).toMatchObject({
      method: 'POST',
      headers: { 'x-amz-target': 'AWSCognitoIdentityProviderService.GetUser' },
      body: JSON.stringify({ AccessToken: 'a.b.c' }),
    });
  });

  it('uses the origin of a real pool issuer as the endpoint', async () => {
    const fetch = stubFetch(reply(200, attributes({ email: 'me@example.test' })));
    const directory = new CognitoUserDirectory({
      ...config,
      COGNITO_ISSUER: 'https://cognito-idp.eu-north-1.amazonaws.com/eu-north-1_AbC123',
    });

    await directory.verifiedEmail('a.b.c');

    expect(fetch.mock.calls[0]?.[0]).toBe('https://cognito-idp.eu-north-1.amazonaws.com/');
  });

  it('accepts a verified address', async () => {
    stubFetch(reply(200, attributes({ email: 'me@example.test', email_verified: 'true' })));
    await expect(new CognitoUserDirectory(config).verifiedEmail('t')).resolves.toBe(
      'me@example.test',
    );
  });

  it.each([
    ['unverified', attributes({ email: 'me@example.test', email_verified: 'false' })],
    ['missing', attributes({ sub: 'user-1' })],
    ['no attributes at all', {}],
  ])('refuses an %s address with 403', async (_label, body) => {
    stubFetch(reply(200, body));
    await expect(new CognitoUserDirectory(config).verifiedEmail('t')).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it.each(['NotAuthorizedException', 'com.amazonaws.cognito#UserNotFoundException'])(
    'treats %s as an invalid token',
    async (type) => {
      stubFetch(reply(400, { __type: type, message: 'Access Token has been revoked' }));
      await expect(new CognitoUserDirectory(config).verifiedEmail('t')).rejects.toBeInstanceOf(
        InvalidAccessTokenError,
      );
    },
  );

  it.each([
    ['a network failure', new TypeError('fetch failed')],
    ['a server error', reply(500, { __type: 'InternalErrorException' })],
    ['an error without a body', new Response('oops', { status: 502 })],
  ])('reports %s as the user pool being unavailable', async (_label, response) => {
    stubFetch(response);
    await expect(new CognitoUserDirectory(config).verifiedEmail('t')).rejects.toBeInstanceOf(
      IdentityProviderUnavailableError,
    );
  });
});
