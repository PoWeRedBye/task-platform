import {
  REFRESH_TOKEN_KEY,
  authReply,
  deferred,
  jsonReply,
  testAuthConfig,
  tokenName,
  userPoolCalls,
  userPoolError,
} from '@test/support/fixtures';

import {
  AuthError,
  confirmSignUp,
  hasRefreshToken,
  renewSession,
  signIn,
  signOut,
  signUp,
} from './auth';

const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();

/** The JSON body and headers of a call to the user pool API. */
function sent(call = 0): { body: Record<string, unknown>; headers: Headers; url: string } {
  const [url, init] = fetchMock.mock.calls[call] ?? [];
  return {
    url: typeof url === 'string' ? url : '',
    headers: new Headers(init?.headers),
    body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>,
  };
}

beforeEach(() => {
  sessionStorage.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});

describe('signIn', () => {
  it('signs in with the password through the user pool API and keeps the refresh token', async () => {
    fetchMock.mockResolvedValue(authReply('access-1', 'refresh-1'));

    const session = await signIn(testAuthConfig, 'ann@example.com', 'correct horse');

    expect(tokenName(session.accessToken)).toBe('access-1');
    expect(session).toMatchObject({ userId: 'user-ann', email: 'ann@example.com' });
    expect(session.expiresAt).toBeGreaterThan(Date.now() + 3_590_000);
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-1');
    expect(hasRefreshToken()).toBe(true);
    const { url, headers, body } = sent();
    expect(url).toBe(`${testAuthConfig.endpoint}/`);
    expect(headers.get('x-amz-target')).toBe('AWSCognitoIdentityProviderService.InitiateAuth');
    expect(headers.get('content-type')).toBe('application/x-amz-json-1.1');
    expect(body).toEqual({
      AuthFlow: 'USER_PASSWORD_AUTH',
      AuthParameters: { USERNAME: 'ann@example.com', PASSWORD: 'correct horse' },
      ClientId: testAuthConfig.clientId,
    });
  });

  it.each(['NotAuthorizedException', 'UserNotFoundException', 'InvalidPasswordException'])(
    'reports %s as wrong credentials, without saying which part was wrong',
    async (type) => {
      fetchMock.mockResolvedValue(userPoolError(type));
      await expect(signIn(testAuthConfig, 'ann@example.com', 'x')).rejects.toEqual(
        new AuthError('Incorrect email or password.'),
      );
      expect(hasRefreshToken()).toBe(false);
    },
  );

  it('flags an unconfirmed account, so the form can ask for the code', async () => {
    fetchMock.mockResolvedValue(userPoolError('UserNotConfirmedException'));
    await expect(signIn(testAuthConfig, 'ann@example.com', 'x')).rejects.toMatchObject({
      message: 'Confirm your email address first.',
      reason: 'not-confirmed',
    });
  });

  it('understands the namespaced exception names real Cognito sends', async () => {
    fetchMock.mockResolvedValue(
      userPoolError('com.amazonaws.cognito.identity.idp.model#NotAuthorizedException'),
    );
    await expect(signIn(testAuthConfig, 'a@b.c', 'x')).rejects.toThrow(
      'Incorrect email or password.',
    );
  });

  it.each([
    ['throttling', userPoolError('TooManyRequestsException'), 'Too many attempts.'],
    ['an unknown exception', userPoolError('InternalErrorException'), 'Something went wrong.'],
    ['an answer without a type', jsonReply(false, {}), 'Something went wrong.'],
    ['an answer without tokens', jsonReply(true, {}), 'Something went wrong.'],
    [
      'an answer without a refresh token',
      authReply('access-1', null),
      'Something went wrong. Please try again.',
    ],
  ])('reports %s with a safe message', async (_case, reply, message) => {
    fetchMock.mockResolvedValue(reply);
    await expect(signIn(testAuthConfig, 'a@b.c', 'x')).rejects.toThrow(message);
  });

  it('explains when the user pool cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(signIn(testAuthConfig, 'a@b.c', 'x')).rejects.toThrow(
      'Cannot reach the sign-in service. Check your connection.',
    );
  });

  it('does not show a parser error for a non-JSON answer', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: () => Promise.reject(new SyntaxError('Unexpected token <')),
    } as Response);
    await expect(signIn(testAuthConfig, 'a@b.c', 'x')).rejects.toThrow(
      'Something went wrong. Please try again.',
    );
  });

  it('rejects tokens whose claims cannot be read', async () => {
    fetchMock.mockResolvedValue(
      jsonReply(true, {
        AuthenticationResult: { AccessToken: 'not-a-jwt', IdToken: 'x.%%%.y', RefreshToken: 'r' },
      }),
    );
    await expect(signIn(testAuthConfig, 'a@b.c', 'x')).rejects.toBeInstanceOf(AuthError);
  });
});

describe('signUp and confirmSignUp', () => {
  it('creates an account with the email as username and attribute', async () => {
    fetchMock.mockResolvedValue(jsonReply(true, { UserConfirmed: false }));

    await signUp(testAuthConfig, 'ann@example.com', 'a long password');

    expect(sent().headers.get('x-amz-target')).toBe('AWSCognitoIdentityProviderService.SignUp');
    expect(sent().body).toEqual({
      Username: 'ann@example.com',
      Password: 'a long password',
      UserAttributes: [{ Name: 'email', Value: 'ann@example.com' }],
      ClientId: testAuthConfig.clientId,
    });
  });

  it.each([
    ['UsernameExistsException', 'An account with this email already exists. Sign in instead.'],
    ['InvalidPasswordException', 'This password is not allowed. Choose a longer one.'],
    ['InvalidParameterException', 'Enter a valid email address.'],
  ])('explains %s', async (type, message) => {
    fetchMock.mockResolvedValue(userPoolError(type));
    await expect(signUp(testAuthConfig, 'a@b.c', 'x')).rejects.toEqual(new AuthError(message));
  });

  it('confirms an account with the code', async () => {
    fetchMock.mockResolvedValue(jsonReply(true, {}));

    await confirmSignUp(testAuthConfig, 'ann@example.com', '123456');

    expect(sent().headers.get('x-amz-target')).toBe(
      'AWSCognitoIdentityProviderService.ConfirmSignUp',
    );
    expect(sent().body).toEqual({
      Username: 'ann@example.com',
      ConfirmationCode: '123456',
      ClientId: testAuthConfig.clientId,
    });
  });

  it.each([
    ['CodeMismatchException', 'This code is not correct.'],
    ['ExpiredCodeException', 'This code has expired. Sign up again to get a new one.'],
    ['UserNotFoundException', 'No account with this email address.'],
  ])('explains %s', async (type, message) => {
    fetchMock.mockResolvedValue(userPoolError(type));
    await expect(confirmSignUp(testAuthConfig, 'a@b.c', '1')).rejects.toEqual(
      new AuthError(message),
    );
  });
});

describe('renewSession', () => {
  it('resolves to null without a refresh token, without calling the user pool', async () => {
    await expect(renewSession(testAuthConfig)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('trades the refresh token for new tokens and keeps it', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValue(authReply('access-2', null));

    const session = await renewSession(testAuthConfig);

    expect(tokenName(session?.accessToken ?? null)).toBe('access-2');
    expect(userPoolCalls(fetchMock)).toEqual(['InitiateAuth:REFRESH_TOKEN_AUTH']);
    expect(sent().body).toMatchObject({ AuthParameters: { REFRESH_TOKEN: 'refresh-1' } });
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-1');
  });

  it('stores a rotated refresh token', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValue(authReply('access-2', 'refresh-2'));

    await renewSession(testAuthConfig);

    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-2');
  });

  it('forgets a refresh token the user pool no longer accepts', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValue(userPoolError('NotAuthorizedException'));

    await expect(renewSession(testAuthConfig)).resolves.toBeNull();
    expect(hasRefreshToken()).toBe(false);
  });

  it('keeps a newer refresh token stored while a refused renewal was in flight', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    const reply = deferred<Response>();
    fetchMock.mockReturnValue(reply.promise);

    const renewal = renewSession(testAuthConfig);
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-new');
    reply.resolve(userPoolError('NotAuthorizedException'));

    await expect(renewal).resolves.toBeNull();
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-new');
  });

  it('keeps the refresh token when the user pool cannot be reached', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(renewSession(testAuthConfig)).rejects.toThrow('Cannot reach the sign-in service');
    expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-1');
  });

  it('hands out no session when the user signed out during the renewal', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    const reply = deferred<Response>();
    fetchMock.mockReturnValue(reply.promise);

    const renewal = renewSession(testAuthConfig);
    sessionStorage.removeItem(REFRESH_TOKEN_KEY);
    reply.resolve(authReply('access-2', null));

    await expect(renewal).resolves.toBeNull();
    expect(hasRefreshToken()).toBe(false);
  });

  it('rejects an answer without usable tokens', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValue(jsonReply(true, { AuthenticationResult: {} }));

    await expect(renewSession(testAuthConfig)).rejects.toBeInstanceOf(AuthError);
  });
});

describe('signOut', () => {
  it('forgets the refresh token and revokes it', () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockResolvedValue(jsonReply(true, {}));

    signOut(testAuthConfig);

    expect(hasRefreshToken()).toBe(false);
    expect(userPoolCalls(fetchMock)).toEqual(['RevokeToken']);
    expect(sent().body).toEqual({ Token: 'refresh-1', ClientId: testAuthConfig.clientId });
  });

  it('ignores a failed revocation and calls nothing without a refresh token', async () => {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1');
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    signOut(testAuthConfig);
    await Promise.resolve();

    signOut(testAuthConfig);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
