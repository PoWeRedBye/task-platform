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

describe('createApiClient', () => {
  it('lists tasks from the configured base URL without a double slash', async () => {
    const fetchMock = jest
      .fn<Promise<Response>, Parameters<typeof fetch>>()
      .mockResolvedValue(jsonResponse(200, []));
    const client = createApiClient('https://api.example.com/', fetchMock);

    await expect(client.listTasks()).resolves.toEqual([]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.example.com/tasks');
  });

  it('posts JSON when creating a task', async () => {
    const task = { id: '1', title: 'A', createdAt: '2026-01-01T00:00:00.000Z' };
    const fetchMock = jest
      .fn<Promise<Response>, Parameters<typeof fetch>>()
      .mockResolvedValue(jsonResponse(201, task));
    const client = createApiClient('https://api.example.com', fetchMock);

    await expect(client.createTask({ title: 'A' })).resolves.toEqual(task);
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"title":"A"}');
    expect(init?.headers).toMatchObject({ 'Content-Type': 'application/json' });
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
