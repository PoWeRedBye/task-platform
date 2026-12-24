/**
 * @jest-environment node
 */
import { ApiError } from './api-client';
import { createIdentityClient } from './identity-client';

type FetchMock = jest.Mock<Promise<Response>, Parameters<typeof fetch>>;

const realFetch = globalThis.fetch;
let fetchMock: FetchMock;

beforeEach(() => {
  fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
  globalThis.fetch = fetchMock;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

function reply(status: number, body?: unknown): Response {
  return body === undefined
    ? new Response(null, { status })
    : new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
}

/** openapi-fetch calls fetch with a single Request object. */
async function sent(call = 0) {
  const request = fetchMock.mock.calls[call]?.[0];
  if (!(request instanceof Request)) throw new Error('expected fetch to receive a Request');
  const body = request.method === 'POST' ? await request.clone().text() : '';
  return {
    method: request.method,
    url: request.url,
    authorization: request.headers.get('authorization'),
    body: body ? (JSON.parse(body) as unknown) : undefined,
  };
}

const auth = {
  getAccessToken: () => 'token-1',
  renewAccessToken: jest.fn<Promise<string | null>, [string]>(),
};
const BASE = 'https://identity.example.com';

describe('createIdentityClient', () => {
  it.each([
    ['getProfile', () => createIdentityClient(auth).getProfile(), 'GET', '/me'],
    [
      'listReceivedInvitations',
      () => createIdentityClient(auth).listReceivedInvitations(),
      'GET',
      '/me/invitations',
    ],
    [
      'listMembers',
      () => createIdentityClient(auth).listMembers('g1'),
      'GET',
      '/groups/g1/members',
    ],
    [
      'listInvitations',
      () => createIdentityClient(auth).listInvitations('g1'),
      'GET',
      '/groups/g1/invitations',
    ],
    [
      'acceptInvitation',
      () => createIdentityClient(auth).acceptInvitation('i1'),
      'POST',
      '/me/invitations/i1/accept',
    ],
  ])('%s sends %s %s with the token and returns the body', async (_name, call, method, path) => {
    fetchMock.mockResolvedValue(reply(200, { ok: true }));

    await expect(call()).resolves.toEqual({ ok: true });
    expect(await sent()).toMatchObject({
      method,
      url: `${BASE}${path}`,
      authorization: 'Bearer token-1',
    });
  });

  it.each([
    [
      'declineInvitation',
      () => createIdentityClient(auth).declineInvitation('i1'),
      '/me/invitations/i1',
    ],
    ['deleteGroup', () => createIdentityClient(auth).deleteGroup('g1'), '/groups/g1'],
    [
      'removeMember',
      () => createIdentityClient(auth).removeMember('g1', 'u2'),
      '/groups/g1/members/u2',
    ],
    [
      'revokeInvitation',
      () => createIdentityClient(auth).revokeInvitation('g1', 'i1'),
      '/groups/g1/invitations/i1',
    ],
  ])('%s sends DELETE %s and resolves on 204', async (_name, call, path) => {
    fetchMock.mockResolvedValue(reply(204));

    await expect(call()).resolves.toBeUndefined();
    expect(await sent()).toMatchObject({ method: 'DELETE', url: `${BASE}${path}` });
  });

  it('creates a group and invites with JSON bodies', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(201, { id: 'g1' }))
      .mockResolvedValueOnce(reply(201, { id: 'i1' }));
    const client = createIdentityClient(auth);

    await client.createGroup('Team');
    await client.invite('g1', 'b@example.com');

    expect(await sent(0)).toMatchObject({ url: `${BASE}/groups`, body: { name: 'Team' } });
    expect(await sent(1)).toMatchObject({
      url: `${BASE}/groups/g1/invitations`,
      body: { email: 'b@example.com' },
    });
  });

  it('turns error bodies into ApiError with the server message', async () => {
    fetchMock.mockResolvedValue(
      reply(409, { statusCode: 409, error: 'Conflict', message: 'You are already in a group' }),
    );

    const error: unknown = await createIdentityClient(auth)
      .createGroup('Team')
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, message: 'You are already in a group' });
  });
});
