import type { Page, Request, Route } from '@playwright/test';

import type { TaskDto } from '@task-platform/api-types-generator';

import { E2E_BUILD_ENV } from '../../playwright.config';

const API = E2E_BUILD_ENV.NEXT_PUBLIC_API_URL;
const COGNITO = E2E_BUILD_ENV.NEXT_PUBLIC_COGNITO_DOMAIN;
export const USER_EMAIL = 'e2e-user@example.com';

/** Fake API + Cognito for one page. Tests read and steer it through these fields. */
export interface FakeBackend {
  tasks: TaskDto[];
  /** Form bodies sent to /oauth2/token, in order. */
  tokenRequests: URLSearchParams[];
  /** Refresh tokens sent to /oauth2/revoke. */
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

/** Unsigned JWT-shaped ID token; the web app only reads its claims. */
function idToken(): string {
  return `${base64Url({ alg: 'none' })}.${base64Url({ sub: 'e2e-user', email: USER_EMAIL })}.x`;
}

export async function fakeBackend(page: Page, appOrigin: string): Promise<FakeBackend> {
  const backend: FakeBackend = {
    tasks: [],
    tokenRequests: [],
    revoked: [],
    rejectNextApiRequest: false,
    refuseRefreshTokens: false,
    writes: [],
    writeDelayMs: 0,
  };
  const validAccessTokens = new Set<string>();
  let currentRefreshToken: string | null = null;
  let issued = 0;
  const cors = {
    'access-control-allow-origin': appOrigin,
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
    // Same as the Function URL CORS in Terraform: without it the app cannot read the cursor.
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

  function issueTokens(): Record<string, unknown> {
    issued += 1;
    const accessToken = `access-${String(issued)}`;
    validAccessTokens.add(accessToken);
    currentRefreshToken = `refresh-${String(issued)}`;
    return {
      access_token: accessToken,
      id_token: idToken(),
      refresh_token: currentRefreshToken,
      expires_in: 3600,
      token_type: 'Bearer',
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

  async function cognito(route: Route, request: Request): Promise<void> {
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const url = new URL(request.url());
    if (url.pathname === '/oauth2/authorize' || url.pathname === '/signup') {
      // The managed login page: the user signs in and Cognito redirects back with a code.
      const back = new URL(url.searchParams.get('redirect_uri') ?? '');
      back.search = new URLSearchParams({
        code: 'e2e-code',
        state: url.searchParams.get('state') ?? '',
      }).toString();
      return route.fulfill({ status: 302, headers: { location: back.toString() } });
    }
    if (url.pathname === '/logout') {
      return route.fulfill({
        status: 302,
        headers: { location: url.searchParams.get('logout_uri') ?? appOrigin },
      });
    }
    const form = new URLSearchParams(request.postData() ?? '');
    if (url.pathname === '/oauth2/revoke') {
      backend.revoked.push(form.get('token') ?? '');
      currentRefreshToken = null;
      return json(route, 200, {});
    }
    if (url.pathname === '/oauth2/token') {
      backend.tokenRequests.push(form);
      const accepted =
        form.get('grant_type') === 'authorization_code'
          ? form.get('code') === 'e2e-code' && Boolean(form.get('code_verifier'))
          : !backend.refuseRefreshTokens && form.get('refresh_token') === currentRefreshToken;
      return accepted
        ? json(route, 200, issueTokens())
        : json(route, 400, { error: 'invalid_grant' });
    }
    return json(route, 404, {});
  }

  await page.route(`${API}/**`, api);
  await page.route(`${COGNITO}/**`, cognito);
  return backend;
}
