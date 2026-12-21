import type { HealthResponse, TaskDto } from '@task-platform/api-types-generator';
import { HealthStatus } from '@task-platform/api-types-generator';

import type { ApiClient, TaskPage } from '@/lib/api-client';
import type { AuthConfig } from '@/lib/auth-config';

/** Same values as jest.env.ts. */
export const testAuthConfig: AuthConfig = {
  domain: 'https://tp-auth.auth.eu-north-1.amazoncognito.com',
  clientId: 'client123',
  googleEnabled: false,
};

export function makeTask(id: string, title: string): TaskDto {
  return { id, title, createdAt: '2026-01-01T10:00:00.000Z' };
}

/** One page of tasks as `listTasks` returns it (the last page unless a cursor is given). */
export function page(tasks: TaskDto[], nextCursor: string | null = null): TaskPage {
  return { tasks, nextCursor };
}

export function fakeApiClient(overrides: Partial<ApiClient> = {}): jest.Mocked<ApiClient> {
  return {
    getHealth: jest.fn().mockResolvedValue(healthy),
    listTasks: jest.fn().mockResolvedValue(page([])),
    createTask: jest.fn(),
    deleteTask: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  } as jest.Mocked<ApiClient>;
}

function base64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

/** Unsigned JWT-shaped ID token; the web app only reads its claims for display. */
function makeIdToken(claims: Record<string, unknown>): string {
  return `${base64UrlJson({ alg: 'RS256' })}.${base64UrlJson(claims)}.signature`;
}

/** sessionStorage key of the refresh token (the tab's sign-in). */
export const REFRESH_TOKEN_KEY = 'task-platform.refresh-token';

/** Token endpoint reply as Cognito sends it for a user. */
export function tokenReply(
  accessToken: string,
  refreshToken: string | null,
  claims: Record<string, unknown> = { sub: 'user-ann', email: 'ann@example.com' },
): Response {
  return jsonReply(true, {
    access_token: accessToken,
    id_token: makeIdToken(claims),
    expires_in: 3600,
    ...(refreshToken ? { refresh_token: refreshToken } : {}),
  });
}

/** Minimal fetch Response for code that reads only `ok` and `json()` (jsdom has no Response). */
export function jsonReply(ok: boolean, body: unknown): Response {
  return { ok, json: () => Promise.resolve(body) } as Response;
}

export const healthy: HealthResponse = { status: HealthStatus.ok, uptime: 1 };

/** A promise the test settles by hand, to observe in-flight states. */
export function deferred<T = void>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}
