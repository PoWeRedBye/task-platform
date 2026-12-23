/**
 * Sign-up, sign-in and session renewal through the Cognito user pool API (JSON over HTTP, the
 * same calls the AWS SDK makes), served locally by cognito-local:
 *
 * - signUp + confirmSignUp: create an account and confirm it with the emailed code (cognito-local
 *   prints the code to its log instead of sending email).
 * - signIn: InitiateAuth with USER_PASSWORD_AUTH; the password goes to the user pool over the
 *   API, because cognito-local has no hosted login page.
 * - renewSession: InitiateAuth with REFRESH_TOKEN_AUTH.
 * - signOut: RevokeToken, which also invalidates the access tokens issued from it.
 *
 * Where tokens live: access and ID tokens only in memory (useAuth), never in storage. The refresh
 * token is in sessionStorage: it survives a reload of this tab, not the tab itself. Script running
 * on this origin could still read it, which is why the CSP allows no inline or third-party
 * scripts.
 */
import type { AuthConfig } from '@/lib/auth-config';

export interface Session {
  accessToken: string;
  /** Epoch milliseconds after which the access token is no longer accepted. */
  expiresAt: number;
  /** Cognito `sub` of the signed-in user. */
  userId: string;
  email: string | null;
}

type AuthFailure = 'not-confirmed' | 'other';

/** Failure with a message that is safe to show to users. */
export class AuthError extends Error {
  constructor(
    message: string,
    /** `not-confirmed`: the account exists but its email code was never entered. */
    readonly reason: AuthFailure = 'other',
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

/** An error answer of the user pool API: `__type` names the exception. */
class UserPoolError extends Error {
  constructor(readonly type: string) {
    super(type);
    this.name = 'UserPoolError';
  }
}

const REFRESH_TOKEN_KEY = 'task-platform.refresh-token';

const FAILED = 'Something went wrong. Please try again.';
const UNREACHABLE = 'Cannot reach the sign-in service. Check your connection.';
const WRONG_CREDENTIALS = 'Incorrect email or password.';

interface AuthenticationResult {
  AccessToken?: unknown;
  IdToken?: unknown;
  RefreshToken?: unknown;
}

/** POSTs one user pool API action; resolves to its JSON answer, rejects with UserPoolError. */
async function callUserPool(
  config: AuthConfig,
  action: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  let response: Response;
  let answer: Record<string, unknown>;
  try {
    response = await fetch(`${config.endpoint}/`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-amz-json-1.1',
        'x-amz-target': `AWSCognitoIdentityProviderService.${action}`,
      },
      body: JSON.stringify({ ...body, ClientId: config.clientId }),
    });
    answer = (await response.json()) as Record<string, unknown>;
  } catch (cause) {
    // A network failure rejects fetch with TypeError; a non-JSON body rejects json() with
    // SyntaxError. Neither message is meant for users.
    throw new AuthError(cause instanceof SyntaxError ? FAILED : UNREACHABLE);
  }
  if (!response.ok) {
    // Real Cognito sends "Namespace#ExceptionName"; cognito-local the bare name.
    const type = typeof answer.__type === 'string' ? answer.__type.split('#').at(-1) : undefined;
    throw new UserPoolError(type ?? 'UnknownError');
  }
  return answer;
}

/** Turns user pool exceptions into user-facing messages; `messages` covers the call's own cases. */
function toAuthError(cause: unknown, messages: Record<string, string>): AuthError {
  if (cause instanceof AuthError) return cause;
  if (cause instanceof UserPoolError) {
    if (cause.type === 'UserNotConfirmedException') {
      return new AuthError('Confirm your email address first.', 'not-confirmed');
    }
    if (cause.type === 'TooManyRequestsException' || cause.type === 'LimitExceededException') {
      return new AuthError('Too many attempts. Please wait a moment and try again.');
    }
    return new AuthError(messages[cause.type] ?? FAILED);
  }
  return new AuthError(FAILED);
}

/** Creates an unconfirmed account; a code to confirm it goes to the email address. */
export async function signUp(config: AuthConfig, email: string, password: string): Promise<void> {
  try {
    await callUserPool(config, 'SignUp', {
      Username: email,
      Password: password,
      UserAttributes: [{ Name: 'email', Value: email }],
    });
  } catch (cause) {
    throw toAuthError(cause, {
      UsernameExistsException: 'An account with this email already exists. Sign in instead.',
      InvalidPasswordException: 'This password is not allowed. Choose a longer one.',
      InvalidParameterException: 'Enter a valid email address.',
    });
  }
}

/** Confirms an account with the code from the sign-up email. */
export async function confirmSignUp(
  config: AuthConfig,
  email: string,
  code: string,
): Promise<void> {
  try {
    await callUserPool(config, 'ConfirmSignUp', { Username: email, ConfirmationCode: code });
  } catch (cause) {
    throw toAuthError(cause, {
      CodeMismatchException: 'This code is not correct.',
      ExpiredCodeException: 'This code has expired. Sign up again to get a new one.',
      UserNotFoundException: 'No account with this email address.',
    });
  }
}

/** Signs in with email and password and keeps the refresh token for this tab. */
export async function signIn(
  config: AuthConfig,
  email: string,
  password: string,
): Promise<Session> {
  let result: AuthenticationResult | undefined;
  try {
    const answer = await callUserPool(config, 'InitiateAuth', {
      AuthFlow: 'USER_PASSWORD_AUTH',
      AuthParameters: { USERNAME: email, PASSWORD: password },
    });
    result = answer.AuthenticationResult as AuthenticationResult | undefined;
  } catch (cause) {
    // Wrong password and unknown user get the same message: no hint which accounts exist.
    throw toAuthError(cause, {
      NotAuthorizedException: WRONG_CREDENTIALS,
      UserNotFoundException: WRONG_CREDENTIALS,
      InvalidPasswordException: WRONG_CREDENTIALS,
    });
  }
  const session = toSession(result);
  if (!session || typeof result?.RefreshToken !== 'string') throw new AuthError(FAILED);
  sessionStorage.setItem(REFRESH_TOKEN_KEY, result.RefreshToken);
  return session;
}

/** Whether this tab holds a refresh token, i.e. a session that can be restored. */
export function hasRefreshToken(): boolean {
  return sessionStorage.getItem(REFRESH_TOKEN_KEY) !== null;
}

/**
 * Trades the stored refresh token for a new session. Resolves to null when there is no refresh
 * token or the user pool no longer accepts it (expired or revoked); the token is then removed.
 * Rejects with AuthError when the user pool cannot be reached, keeping the token so a later
 * attempt can succeed.
 */
export async function renewSession(config: AuthConfig): Promise<Session | null> {
  const refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY);
  if (!refreshToken) return null;
  let result: AuthenticationResult | undefined;
  try {
    const answer = await callUserPool(config, 'InitiateAuth', {
      AuthFlow: 'REFRESH_TOKEN_AUTH',
      AuthParameters: { REFRESH_TOKEN: refreshToken },
    });
    result = answer.AuthenticationResult as AuthenticationResult | undefined;
  } catch (cause) {
    if (cause instanceof UserPoolError && cause.type === 'NotAuthorizedException') {
      // This refresh token is dead; forget it unless the tab already holds another one.
      if (sessionStorage.getItem(REFRESH_TOKEN_KEY) === refreshToken) {
        sessionStorage.removeItem(REFRESH_TOKEN_KEY);
      }
      return null;
    }
    throw toAuthError(cause, {});
  }
  // Signed out while the renewal was in flight: do not hand out a session again.
  if (sessionStorage.getItem(REFRESH_TOKEN_KEY) !== refreshToken) return null;
  const session = toSession(result);
  if (!session) throw new AuthError(FAILED);
  // Real Cognito may rotate the refresh token; cognito-local keeps the same one.
  if (typeof result?.RefreshToken === 'string') {
    sessionStorage.setItem(REFRESH_TOKEN_KEY, result.RefreshToken);
  }
  return session;
}

/** Forgets the refresh token and revokes it (and every token issued from it). */
export function signOut(config: AuthConfig): void {
  const refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  if (refreshToken) {
    // Best effort: the session is gone from this tab even if the revocation does not arrive.
    callUserPool(config, 'RevokeToken', { Token: refreshToken }).catch(() => undefined);
  }
}

function toSession(result: AuthenticationResult | undefined): Session | null {
  const accessToken = result?.AccessToken;
  const idToken = result?.IdToken;
  if (typeof accessToken !== 'string' || typeof idToken !== 'string') return null;
  const access = readClaims(accessToken);
  const id = readClaims(idToken);
  if (typeof access?.exp !== 'number' || typeof id?.sub !== 'string') return null;
  return {
    accessToken,
    expiresAt: access.exp * 1000,
    userId: id.sub,
    email: typeof id.email === 'string' ? id.email : null,
  };
}

/**
 * Display, keying and timing only: reads claims without verifying the signature. The API never
 * trusts this; it verifies the access token itself.
 */
function readClaims(token: string): Record<string, unknown> | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const binary = atob(payload.replaceAll('-', '+').replaceAll('_', '/'));
    const json = new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
    const claims: unknown = JSON.parse(json);
    return typeof claims === 'object' && claims !== null
      ? (claims as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
