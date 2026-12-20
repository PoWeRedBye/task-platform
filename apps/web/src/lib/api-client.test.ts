/**
 * @jest-environment node
 */
import { ApiError, createApiClient, trimTrailingSlashes } from './api-client';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

type FetchMock = jest.Mock<Promise<Response>, Parameters<typeof fetch>>;

/** openapi-fetch calls fetch with a single Request object. */
function sentRequest(fetchMock: FetchMock): Request {
  const request = fetchMock.mock.calls[0]?.[0];
  if (!(request instanceof Request)) throw new Error('expected fetch to receive a Request');
  return request;
}

describe('createApiClient', () => {
  it('lists tasks from the configured base URL without a double slash', async () => {
    const fetchMock = jest
      .fn<Promise<Response>, Parameters<typeof fetch>>()
      .mockResolvedValue(jsonResponse(200, []));
    const client = createApiClient('https://api.example.com/', fetchMock);

    await expect(client.listTasks()).resolves.toEqual([]);
    expect(sentRequest(fetchMock).url).toBe('https://api.example.com/tasks');
  });

  it('posts JSON when creating a task', async () => {
    const task = { id: '1', title: 'A', createdAt: '2026-01-01T00:00:00.000Z' };
    const fetchMock = jest
      .fn<Promise<Response>, Parameters<typeof fetch>>()
      .mockResolvedValue(jsonResponse(201, task));
    const client = createApiClient('https://api.example.com', fetchMock);

    await expect(client.createTask({ title: 'A' })).resolves.toEqual(task);
    const request = sentRequest(fetchMock);
    expect(request.method).toBe('POST');
    await expect(request.text()).resolves.toBe('{"title":"A"}');
    expect(request.headers.get('Content-Type')).toBe('application/json');
  });

  it('sends DELETE without a body and accepts 204 No Content', async () => {
    const fetchMock = jest
      .fn<Promise<Response>, Parameters<typeof fetch>>()
      .mockResolvedValue(new Response(null, { status: 204 }));
    const client = createApiClient('https://api.example.com', fetchMock);

    await expect(client.deleteTask('6b26e0a6a2cbc872127ed902')).resolves.toBeUndefined();
    const request = sentRequest(fetchMock);
    expect(request.url).toBe('https://api.example.com/tasks/6b26e0a6a2cbc872127ed902');
    expect(request.method).toBe('DELETE');
    expect(request.body).toBeNull();
  });

  it('reports 404 on delete as ApiError with the server message', async () => {
    const fetchMock = jest
      .fn<Promise<Response>, Parameters<typeof fetch>>()
      .mockResolvedValue(
        jsonResponse(404, { statusCode: 404, error: 'Not Found', message: 'Task not found' }),
      );
    const client = createApiClient('https://api.example.com', fetchMock);

    await expect(client.deleteTask('x')).rejects.toMatchObject({
      status: 404,
      message: 'Task not found',
    });
  });

  it('surfaces the first validation issue for 400 responses', async () => {
    const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockResolvedValue(
      jsonResponse(400, {
        statusCode: 400,
        error: 'Bad Request',
        message: 'Validation failed',
        issues: [{ path: 'title', message: 'Title must not be empty' }],
      }),
    );
    const client = createApiClient('https://api.example.com', fetchMock);

    await expect(client.createTask({ title: '' })).rejects.toMatchObject({
      name: 'ApiError',
      status: 400,
      message: 'Title must not be empty',
    });
  });

  it('adds the request id to server errors so users can report it', async () => {
    const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockResolvedValue(
      new Response(JSON.stringify({ statusCode: 500, message: 'Internal server error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', 'x-request-id': 'abc-123' },
      }),
    );
    const client = createApiClient('https://api.example.com', fetchMock);

    await expect(client.listTasks()).rejects.toMatchObject({
      status: 500,
      requestId: 'abc-123',
      message: 'The server had a problem. Please try again shortly. (Reference: abc-123)',
    });
  });

  it('keeps client errors free of the reference but still records the id', async () => {
    const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockResolvedValue(
      new Response(JSON.stringify({ statusCode: 404, message: 'Task not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json', 'x-request-id': 'abc-404' },
      }),
    );
    const client = createApiClient('https://api.example.com', fetchMock);

    await expect(client.deleteTask('x')).rejects.toMatchObject({
      message: 'Task not found',
      requestId: 'abc-404',
    });
  });

  it('hides server error details behind a friendly message for 5xx', async () => {
    const fetchMock = jest
      .fn<Promise<Response>, Parameters<typeof fetch>>()
      .mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));
    const client = createApiClient('https://api.example.com', fetchMock);

    await expect(client.listTasks()).rejects.toMatchObject({
      status: 502,
      message: 'The server had a problem. Please try again shortly.',
    });
  });

  it('reports network failures as ApiError without a status', async () => {
    const fetchMock = jest
      .fn<Promise<Response>, Parameters<typeof fetch>>()
      .mockRejectedValue(new TypeError('Failed to fetch'));
    const client = createApiClient('https://api.example.com', fetchMock);

    const error: unknown = await client.getHealth().catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: null,
      message: 'Cannot reach the server. Check your connection.',
    });
  });

  it('rethrows caller aborts unchanged', async () => {
    const abort = new DOMException('Aborted', 'AbortError');
    const fetchMock = jest
      .fn<Promise<Response>, Parameters<typeof fetch>>()
      .mockRejectedValue(abort);
    const client = createApiClient('https://api.example.com', fetchMock);
    const controller = new AbortController();
    controller.abort();

    await expect(client.listTasks(controller.signal)).rejects.toBe(abort);
  });
});

describe('trimTrailingSlashes', () => {
  it.each([
    ['https://api.example.com', 'https://api.example.com'],
    ['https://api.example.com/', 'https://api.example.com'],
    ['https://api.example.com///', 'https://api.example.com'],
    ['', ''],
    ['///', ''],
  ])('%j -> %j', (input, expected) => {
    expect(trimTrailingSlashes(input)).toBe(expected);
  });
});

describe('createApiClient with auth', () => {
  it('sends the access token as a bearer token', async () => {
    const fetchMock = jest
      .fn<Promise<Response>, Parameters<typeof fetch>>()
      .mockResolvedValue(jsonResponse(200, []));
    const client = createApiClient('https://api.example.com', fetchMock, {
      getAccessToken: () => 'abc.def.ghi',
    });

    await client.listTasks();
    expect(sentRequest(fetchMock).headers.get('authorization')).toBe('Bearer abc.def.ghi');
  });

  it('sends no Authorization header while signed out', async () => {
    const fetchMock = jest
      .fn<Promise<Response>, Parameters<typeof fetch>>()
      .mockResolvedValue(jsonResponse(200, { status: 'ok', uptime: 1 }));
    const client = createApiClient('https://api.example.com', fetchMock, {
      getAccessToken: () => null,
    });

    await client.getHealth();
    expect(sentRequest(fetchMock).headers.has('authorization')).toBe(false);
  });

  it('reports a rejected token and throws a session-expired error', async () => {
    const fetchMock = jest
      .fn<Promise<Response>, Parameters<typeof fetch>>()
      .mockResolvedValue(
        jsonResponse(401, { statusCode: 401, error: 'Unauthorized', message: 'Invalid token' }),
      );
    const onUnauthorized = jest.fn();
    const client = createApiClient('https://api.example.com', fetchMock, {
      getAccessToken: () => 'expired',
      onUnauthorized,
    });

    await expect(client.listTasks()).rejects.toMatchObject({
      status: 401,
      message: 'Your session has expired. Please sign in again.',
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
