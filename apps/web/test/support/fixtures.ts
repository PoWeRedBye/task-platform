import type {
  GroupDto,
  HealthResponse,
  InvitationDto,
  MemberDto,
  ProfileDto,
  ReceivedInvitationDto,
  TaskDto,
} from '@task-platform/api-types-generator';
import { HealthStatus } from '@task-platform/api-types-generator';

import type { ApiClient, TaskPage } from '@/lib/api-client';
import type { AuthConfig } from '@/lib/auth-config';
import type { IdentityClient } from '@/lib/identity-client';

/** Same values as jest.env.ts. */
export const testAuthConfig: AuthConfig = {
  endpoint: 'http://cognito.example:9229',
  clientId: 'client123',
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

export function makeGroup(overrides: Partial<GroupDto> = {}): GroupDto {
  return {
    id: 'group-1',
    name: 'Platform team',
    isAdmin: true,
    createdAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

export function makeProfile(group: GroupDto | null = null): ProfileDto {
  return { id: 'user-ann', email: 'ann@example.com', group };
}

export function makeMember(userId: string, email: string, isAdmin = false): MemberDto {
  return { userId, email, isAdmin, joinedAt: '2026-12-01T10:00:00.000Z' };
}

export function makeInvitation(id: string, email: string): InvitationDto {
  return { id, email, createdAt: '2026-12-02T10:00:00.000Z' };
}

export function makeReceivedInvitation(id: string, groupName: string): ReceivedInvitationDto {
  return {
    id,
    groupId: `group-of-${id}`,
    groupName,
    invitedByEmail: 'boss@example.com',
    createdAt: '2026-12-02T10:00:00.000Z',
  };
}

/** Identity client whose reads answer "no group, no invitations" unless overridden. */
export function fakeIdentityClient(
  overrides: Partial<IdentityClient> = {},
): jest.Mocked<IdentityClient> {
  return {
    getProfile: jest.fn().mockResolvedValue(makeProfile()),
    listReceivedInvitations: jest.fn().mockResolvedValue([]),
    acceptInvitation: jest.fn(),
    declineInvitation: jest.fn().mockResolvedValue(undefined),
    createGroup: jest.fn(),
    deleteGroup: jest.fn().mockResolvedValue(undefined),
    listMembers: jest.fn().mockResolvedValue([]),
    removeMember: jest.fn().mockResolvedValue(undefined),
    listInvitations: jest.fn().mockResolvedValue([]),
    invite: jest.fn(),
    revokeInvitation: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  } as jest.Mocked<IdentityClient>;
}

function base64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

/** Unsigned JWT-shaped token; the web app only reads its claims. */
function makeJwt(claims: Record<string, unknown>): string {
  return `${base64UrlJson({ alg: 'RS256' })}.${base64UrlJson(claims)}.signature`;
}

/** sessionStorage key of the refresh token (the tab's sign-in). */
export const REFRESH_TOKEN_KEY = 'task-platform.refresh-token';

/**
 * Access token named `name` (kept in its `jti`, see tokenName) that expires `lifetimeSeconds`
 * from now.
 */
function accessToken(name: string, lifetimeSeconds = 3600): string {
  const now = Math.floor(Date.now() / 1000);
  return makeJwt({ sub: 'user-ann', token_use: 'access', jti: name, exp: now + lifetimeSeconds });
}

/** The name an access token was made with (accessToken), or null. */
export function tokenName(token: string | null): string | null {
  const payload = token?.split('.')[1];
  if (!payload) return null;
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { jti?: string };
  return claims.jti ?? null;
}

/** InitiateAuth answer of the user pool API: tokens for a user. */
export function authReply(
  access: string,
  refreshToken: string | null,
  claims: Record<string, unknown> = { sub: 'user-ann', email: 'ann@example.com' },
): Response {
  return jsonReply(true, {
    AuthenticationResult: {
      AccessToken: accessToken(access),
      IdToken: makeJwt(claims),
      ...(refreshToken ? { RefreshToken: refreshToken } : {}),
    },
  });
}

/** Error answer of the user pool API, e.g. NotAuthorizedException. */
export function userPoolError(type: string): Response {
  return jsonReply(false, { __type: type, message: type });
}

/** `<action>` or `<action>:<AuthFlow>` of each call to the user pool API, in order. */
export function userPoolCalls(fetchMock: jest.Mock): string[] {
  return (fetchMock.mock.calls as [string, RequestInit | undefined][])
    .filter(([url]) => url.startsWith(testAuthConfig.endpoint))
    .map(([, init]) => {
      const headers = new Headers(init?.headers);
      const action = (headers.get('x-amz-target') ?? '').split('.').at(-1) ?? '';
      const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
        AuthFlow?: string;
      };
      return body.AuthFlow ? `${action}:${body.AuthFlow}` : action;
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
