import type { Page, Request, Route } from '@playwright/test';

import type { TaskDto } from '@task-platform/api-types-generator';

import { E2E_BUILD_ENV } from '../../playwright.config';
import type { FakeIdentity } from './fake-identity';
import { fakeIdentity } from './fake-identity';

const API = E2E_BUILD_ENV.NEXT_PUBLIC_API_URL;
const IDENTITY = E2E_BUILD_ENV.NEXT_PUBLIC_IDENTITY_URL;
const USER_POOL = E2E_BUILD_ENV.NEXT_PUBLIC_COGNITO_ENDPOINT;
export const USER_EMAIL = 'e2e-user@example.com';
export const USER_PASSWORD = 'e2e password 123';
/** The confirmation code the fake user pool "emails" for every sign-up. */
export const CONFIRMATION_CODE = '123456';

/** Fake API, identity service and user pool for one page. Tests read and steer it through these fields. */
export interface FakeBackend {
  /** The identity service: the user's group, members and invitations. */
  identity: FakeIdentity;
  tasks: TaskDto[];
  /** User pool calls, as `<action>` or `InitiateAuth:<AuthFlow>`, in order. */
  userPoolCalls: string[];
  /** Refresh tokens sent to RevokeToken. */
  revoked: string[];
  /** Answer the next authenticated API request with 401, as for an expired token. */
  rejectNextApiRequest: boolean;
  /** Refuse every refresh token, as after a revocation elsewhere. */
  refuseRefreshTokens: boolean;
  /** Creates and deletes received, as `POST /tasks` / `DELETE /tasks/<id>`. */
  writes: string[];
  /** Answer creates and deletes only after this many milliseconds, like a slow network. */
  writeDelayMs: number;
}

function base64Url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

/** Unsigned JWT-shaped token; the web app only reads its claims. */
function jwt(claims: Record<string, unknown>): string {
  return `${base64Url({ alg: 'none' })}.${base64Url(claims)}.x`;
}

interface UserPoolRequest {
  ClientId?: string;
  AuthFlow?: string;
  AuthParameters?: Record<string, string>;
  Username?: string;
  Password?: string;
  ConfirmationCode?: string;
  Token?: string;
}

export async function fakeBackend(page: Page, appOrigin: string): Promise<FakeBackend> {
  const identity = fakeIdentity(USER_EMAIL, (route, status, body) => json(route, status, body));
  const backend: FakeBackend = {
    identity: identity.state,
    tasks: [],
    userPoolCalls: [],
    revoked: [],
    rejectNextApiRequest: false,
    refuseRefreshTokens: false,
    writes: [],
    writeDelayMs: 0,
  };
  const validAccessTokens = new Set<string>();
  // One confirmed account; sign-ups add unconfirmed ones (email → password).
  const accounts = new Map([[USER_EMAIL, { password: USER_PASSWORD, confirmed: true }]]);
  const refreshTokens = new Set<string>();
  let issued = 0;
  const cors = {
    'access-control-allow-origin': appOrigin,
    'access-control-allow-headers': 'authorization, content-type, x-amz-target',
    'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
    // Same as the API's CORS in main.ts: without it the app cannot read the cursor.
    'access-control-expose-headers': 'x-request-id, x-next-cursor',
  };
  const json = (route: Route, status: number, body?: unknown, headers = {}) =>
    route.fulfill({
      status,
      headers: {
        ...cors,
        ...headers,
        'content-type': 'application/json',
        'x-request-id': 'e2e-request',
      },
      body: body === undefined ? '' : JSON.stringify(body),
    });

  /** GET /tasks like the API: pages of `limit` (default 20), cursor in x-next-cursor. */
  function listPage(route: Route, url: URL): Promise<void> {
    const limit = Number(url.searchParams.get('limit') ?? '20');
    const cursor = url.searchParams.get('cursor');
    const start = cursor ? backend.tasks.findIndex((task) => task.id === cursor) + 1 : 0;
    const tasks = backend.tasks.slice(start, start + limit);
    const more = start + limit < backend.tasks.length;
    const last = tasks.at(-1);
    return json(route, 200, tasks, more && last ? { 'x-next-cursor': last.id } : {});
  }

  /** Tokens like cognito-local: a refresh token only for a password sign-in. */
  function issueTokens(withRefreshToken: boolean): Record<string, unknown> {
    issued += 1;
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const accessToken = jwt({ sub: 'e2e-user', token_use: 'access', exp, jti: String(issued) });
    validAccessTokens.add(accessToken);
    const refreshToken = `refresh-${String(issued)}`;
    if (withRefreshToken) refreshTokens.add(refreshToken);
    return {
      AuthenticationResult: {
        AccessToken: accessToken,
        IdToken: jwt({ sub: 'e2e-user', email: USER_EMAIL, exp }),
        ...(withRefreshToken ? { RefreshToken: refreshToken } : {}),
      },
    };
  }

  async function api(route: Route, request: Request): Promise<void> {
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const url = new URL(request.url());
    const path = url.pathname;
    if (path === '/health') return json(route, 200, { status: 'ok', uptime: 1 });

    const token = request.headers().authorization?.replace(/^Bearer /, '') ?? '';
    if (backend.rejectNextApiRequest || !validAccessTokens.has(token)) {
      backend.rejectNextApiRequest = false;
      return json(route, 401, { statusCode: 401, error: 'Unauthorized', message: 'Invalid token' });
    }
    if (path === '/tasks' && request.method() === 'GET') return listPage(route, url);
    if (request.method() === 'POST' || request.method() === 'DELETE') {
      backend.writes.push(`${request.method()} ${path}`);
      await new Promise((resolve) => setTimeout(resolve, backend.writeDelayMs));
    }
    if (path === '/tasks' && request.method() === 'POST') {
      const { title } = request.postDataJSON() as { title: string };
      const task = { id: `task-${String(Date.now())}`, title, createdAt: new Date().toISOString() };
      backend.tasks.unshift(task);
      return json(route, 201, task);
    }
    const id = /^\/tasks\/([^/]+)$/.exec(path)?.[1];
    if (id && request.method() === 'DELETE') {
      backend.tasks = backend.tasks.filter((task) => task.id !== id);
      return json(route, 204);
    }
    return json(route, 404, { statusCode: 404, error: 'Not Found', message: 'Not found' });
  }

  /** Same CORS and token check as the API, then the identity routes. */
  async function identityService(route: Route, request: Request): Promise<void> {
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (new URL(request.url()).pathname === '/health') {
      return json(route, 200, { status: 'ok', uptime: 1 });
    }
    const token = request.headers().authorization?.replace(/^Bearer /, '') ?? '';
    if (!validAccessTokens.has(token)) {
      return json(route, 401, { statusCode: 401, error: 'Unauthorized', message: 'Invalid token' });
    }
    return identity.handle(route, request);
  }

  function initiateAuth(route: Route, body: UserPoolRequest): Promise<void> {
    const params = body.AuthParameters ?? {};
    if (body.AuthFlow === 'USER_PASSWORD_AUTH') {
      const account = accounts.get(params.USERNAME ?? '');
      if (!account || account.password !== params.PASSWORD) {
        return json(route, 400, { __type: 'NotAuthorizedException' });
      }
      if (!account.confirmed) return json(route, 400, { __type: 'UserNotConfirmedException' });
      return json(route, 200, issueTokens(true));
    }
    const accepted =
      body.AuthFlow === 'REFRESH_TOKEN_AUTH' &&
      !backend.refuseRefreshTokens &&
      refreshTokens.has(params.REFRESH_TOKEN ?? '');
    return accepted
      ? json(route, 200, issueTokens(false))
      : json(route, 400, { __type: 'NotAuthorizedException' });
  }

  /** The user pool API: one POST endpoint, the action in x-amz-target. */
  async function userPool(route: Route, request: Request): Promise<void> {
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const action = (request.headers()['x-amz-target'] ?? '').split('.').at(-1) ?? '';
    const body = request.postDataJSON() as UserPoolRequest;
    backend.userPoolCalls.push(body.AuthFlow ? `${action}:${body.AuthFlow}` : action);
    if (body.ClientId !== E2E_BUILD_ENV.NEXT_PUBLIC_COGNITO_CLIENT_ID) {
      return json(route, 400, { __type: 'ResourceNotFoundException' });
    }
    const username = body.Username ?? '';
    switch (action) {
      case 'InitiateAuth':
        return initiateAuth(route, body);
      case 'SignUp':
        if (accounts.has(username)) return json(route, 400, { __type: 'UsernameExistsException' });
        accounts.set(username, { password: body.Password ?? '', confirmed: false });
        return json(route, 200, { UserConfirmed: false, UserSub: `sub-${username}` });
      case 'ConfirmSignUp': {
        const account = accounts.get(username);
        if (!account) return json(route, 400, { __type: 'UserNotFoundException' });
        if (body.ConfirmationCode !== CONFIRMATION_CODE) {
          return json(route, 400, { __type: 'CodeMismatchException' });
        }
        account.confirmed = true;
        return json(route, 200, {});
      }
      case 'RevokeToken':
        backend.revoked.push(body.Token ?? '');
        refreshTokens.delete(body.Token ?? '');
        return json(route, 200, {});
      default:
        return json(route, 400, { __type: 'UnknownOperationException' });
    }
  }

  await page.route(`${API}/**`, api);
  await page.route(`${IDENTITY}/**`, identityService);
  await page.route(`${USER_POOL}/**`, userPool);
  return backend;
}
