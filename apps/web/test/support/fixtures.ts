import type { HealthResponse, TaskDto } from '@task-platform/api-types-generator';
import { HealthStatus } from '@task-platform/api-types-generator';

import type { ApiClient } from '@/lib/api-client';
import type { Session } from '@/lib/auth';
import { SESSION_KEY } from '@/lib/auth';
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

export function fakeApiClient(overrides: Partial<ApiClient> = {}): jest.Mocked<ApiClient> {
  return {
    getHealth: jest.fn().mockResolvedValue(healthy),
    listTasks: jest.fn().mockResolvedValue([]),
    createTask: jest.fn(),
    deleteTask: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  } as jest.Mocked<ApiClient>;
}

function base64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

/** Unsigned JWT-shaped ID token; the web app only reads its claims for display. */
export function makeIdToken(claims: Record<string, unknown>): string {
  return `${base64UrlJson({ alg: 'RS256' })}.${base64UrlJson(claims)}.signature`;
}

export function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    accessToken: 'access-1',
    idToken: makeIdToken({ email: 'ann@example.com' }),
    expiresAt: Date.now() + 3_600_000,
    email: 'ann@example.com',
    ...overrides,
  };
}

export function storeSession(session: Session): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

/** Simulates another tab changing the stored session (the browser fires `storage` events). */
export function changeSessionInAnotherTab(session: Session | null): void {
  if (session) storeSession(session);
  else localStorage.removeItem(SESSION_KEY);
  window.dispatchEvent(new StorageEvent('storage', { key: SESSION_KEY }));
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
