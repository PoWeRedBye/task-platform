/**
 * @jest-environment node
 */
import { ApiError, createApiClient } from './api-client';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

type FetchMock = jest.Mock<Promise<Response>, Parameters<typeof fetch>>;

const realFetch = globalThis.fetch;

/** Replaces the global fetch (the client resolves it per request) for one test. */
function mockFetch(): FetchMock {
  const fetchMock: FetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
  globalThis.fetch = fetchMock;
  return fetchMock;
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

/** openapi-fetch calls fetch with a single Request object. */
function sentRequest(fetchMock: FetchMock, call = 0): Request {
  const request = fetchMock.mock.calls[call]?.[0];
  if (!(request instanceof Request)) throw new Error('expected fetch to receive a Request');
  return request;
}

describe('createApiClient', () => {
  it('lists the first page from the configured base URL without a double slash', async () => {
    const fetchMock = mockFetch().mockResolvedValue(jsonResponse(200, []));
    const client = createApiClient();

    await expect(client.listTasks(null)).resolves.toEqual({ tasks: [], nextCursor: null });
    expect(sentRequest(fetchMock).url).toBe('https://api.example.com/tasks');
  });

  it('asks for the page after a cursor and returns the next cursor from the header', async () => {
    const task = { id: '1', title: 'A', createdAt: '2026-01-01T00:00:00.000Z' };
    const reply = jsonResponse(200, [task]);
    reply.headers.set('x-next-cursor', 'cursor-2');
    const fetchMock = mockFetch().mockResolvedValue(reply);
    const client = createApiClient();

    await expect(client.listTasks('cursor-1')).resolves.toEqual({
      tasks: [task],
      nextCursor: 'cursor-2',
    });
    expect(sentRequest(fetchMock).url).toBe('https://api.example.com/tasks?cursor=cursor-1');
  });

  it('posts JSON when creating a task', async () => {
    const task = { id: '1', title: 'A', createdAt: '2026-01-01T00:00:00.000Z' };
    const fetchMock = mockFetch().mockResolvedValue(jsonResponse(201, task));
    const client = createApiClient();

    await expect(client.createTask({ title: 'A' })).resolves.toEqual(task);
    const request = sentRequest(fetchMock);
    expect(request.method).toBe('POST');
    await expect(request.text()).resolves.toBe('{"title":"A"}');
    expect(request.headers.get('Content-Type')).toBe('application/json');
  });

  it('sends DELETE without a body and accepts 204 No Content', async () => {
    const fetchMock = mockFetch().mockResolvedValue(new Response(null, { status: 204 }));
    const client = createApiClient();

    await expect(client.deleteTask('6b26e0a6a2cbc872127ed902')).resolves.toBeUndefined();
    const request = sentRequest(fetchMock);
    expect(request.url).toBe('https://api.example.com/tasks/6b26e0a6a2cbc872127ed902');
    expect(request.method).toBe('DELETE');
    expect(request.body).toBeNull();
  });

  it('reports 404 on delete as ApiError with the server message', async () => {
    mockFetch().mockResolvedValue(
      jsonResponse(404, { statusCode: 404, error: 'Not Found', message: 'Task not found' }),
    );
    const client = createApiClient();

    await expect(client.deleteTask('x')).rejects.toMatchObject({
      status: 404,
      message: 'Task not found',
    });
  });

  it('surfaces the first validation issue for 400 responses', async () => {
    mockFetch().mockResolvedValue(
      jsonResponse(400, {
        statusCode: 400,
        error: 'Bad Request',
        message: 'Validation failed',
        issues: [{ path: 'title', message: 'Title must not be empty' }],
      }),
    );
    const client = createApiClient();

    await expect(client.createTask({ title: '' })).rejects.toMatchObject({
      name: 'ApiError',
      status: 400,
      message: 'Title must not be empty',
    });
  });

  it('adds the request id to server errors so users can report it', async () => {
    mockFetch().mockResolvedValue(
      new Response(JSON.stringify({ statusCode: 500, message: 'Internal server error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', 'x-request-id': 'abc-123' },
      }),
    );
    const client = createApiClient();

    await expect(client.listTasks(null)).rejects.toMatchObject({
      status: 500,
      requestId: 'abc-123',
      message: 'The server had a problem. Please try again shortly. (Reference: abc-123)',
    });
  });

  it('keeps client errors free of the reference but still records the id', async () => {
    mockFetch().mockResolvedValue(
      new Response(JSON.stringify({ statusCode: 404, message: 'Task not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json', 'x-request-id': 'abc-404' },
      }),
    );
    const client = createApiClient();

    await expect(client.deleteTask('x')).rejects.toMatchObject({
      message: 'Task not found',
      requestId: 'abc-404',
    });
  });

  it('hides server error details behind a friendly message for 5xx', async () => {
    mockFetch().mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));
    const client = createApiClient();

    await expect(client.listTasks(null)).rejects.toMatchObject({
      status: 502,
      message: 'The server had a problem. Please try again shortly.',
    });
  });

  it('reports network failures as ApiError without a status', async () => {
    mockFetch().mockRejectedValue(new TypeError('Failed to fetch'));
    const client = createApiClient();

    const error: unknown = await client.getHealth().catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: null,
      message: 'Cannot reach the server. Check your connection.',
    });
  });

  it('rethrows caller aborts unchanged', async () => {
    const abort = new DOMException('Aborted', 'AbortError');
    mockFetch().mockRejectedValue(abort);
    const client = createApiClient();
    const controller = new AbortController();
    controller.abort();

    await expect(client.listTasks(null, controller.signal)).rejects.toBe(abort);
  });
});

describe('createApiClient with auth', () => {
  function authWith(token: string | null, renewed: string | null = null) {
    return {
      getAccessToken: jest.fn(() => token),
      renewAccessToken: jest.fn<Promise<string | null>, [string]>().mockResolvedValue(renewed),
    };
  }
  const unauthorized = () =>
    jsonResponse(401, { statusCode: 401, error: 'Unauthorized', message: 'Invalid token' });

  it('sends the access token as a bearer token', async () => {
    const fetchMock = mockFetch().mockResolvedValue(jsonResponse(200, []));
    const client = createApiClient(authWith('abc.def.ghi'));

    await client.listTasks(null);
    expect(sentRequest(fetchMock).headers.get('authorization')).toBe('Bearer abc.def.ghi');
  });

  it('sends no Authorization header while signed out', async () => {
    const fetchMock = mockFetch().mockResolvedValue(jsonResponse(200, { status: 'ok', uptime: 1 }));
    const client = createApiClient(authWith(null));

    await client.getHealth();
    expect(sentRequest(fetchMock).headers.has('authorization')).toBe(false);
  });

  it('does not try to renew after a 401 for a request sent without a token', async () => {
    const fetchMock = mockFetch().mockResolvedValue(unauthorized());
    const auth = authWith(null);
    const client = createApiClient(auth);

    await expect(client.listTasks(null)).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(auth.renewAccessToken).not.toHaveBeenCalled();
  });

  it('renews a rejected token and retries the request once with the new one', async () => {
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(jsonResponse(201, { id: '1', title: 'Buy milk', createdAt: 'now' }));
    const auth = authWith('expired', 'fresh');
    const client = createApiClient(auth);

    await expect(client.createTask({ title: 'Buy milk' })).resolves.toMatchObject({ id: '1' });

    expect(auth.renewAccessToken).toHaveBeenCalledWith('expired');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const retry = sentRequest(fetchMock, 1);
    expect(retry.headers.get('authorization')).toBe('Bearer fresh');
    await expect(retry.json()).resolves.toEqual({ title: 'Buy milk' });
  });

  it('throws a session-expired error when the session cannot be renewed', async () => {
    const fetchMock = mockFetch().mockResolvedValue(unauthorized());
    const client = createApiClient(authWith('expired', null));

    await expect(client.listTasks(null)).rejects.toMatchObject({
      status: 401,
      message: 'Your session has expired. Please sign in again.',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry a second time when the renewed token is rejected too', async () => {
    const fetchMock = mockFetch()
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(unauthorized());
    const auth = authWith('expired', 'fresh');
    const client = createApiClient(auth);

    await expect(client.listTasks(null)).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(auth.renewAccessToken).toHaveBeenCalledTimes(1);
  });
});
