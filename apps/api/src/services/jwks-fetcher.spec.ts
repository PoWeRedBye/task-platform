import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { FetchError } from 'aws-jwt-verify/error';

import { JwksFetcher } from './jwks-fetcher.js';

const URI = 'http://localhost:9229/local_pool/.well-known/jwks.json';
const realFetch = globalThis.fetch;

function stubFetch(implementation: () => Promise<Response>) {
  const fetchMock = jest.fn<typeof fetch>(implementation);
  globalThis.fetch = fetchMock;
  return fetchMock;
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('JwksFetcher', () => {
  it('downloads the key set over plain HTTP, with a timeout', async () => {
    const body = '{"keys":[]}';
    const fetchMock = stubFetch(() => Promise.resolve(new Response(body, { status: 200 })));

    const result = await new JwksFetcher().fetch(URI);

    expect(new TextDecoder().decode(result)).toBe(body);
    expect(fetchMock).toHaveBeenCalledWith(
      URI,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('reports an error status as a FetchError', async () => {
    stubFetch(() => Promise.resolve(new Response('nope', { status: 503 })));

    const result = new JwksFetcher().fetch(URI);

    await expect(result).rejects.toBeInstanceOf(FetchError);
    await expect(result).rejects.toThrow('status 503');
  });

  it('reports a network failure or timeout as a FetchError', async () => {
    stubFetch(() => Promise.reject(new TypeError('fetch failed')));
    await expect(new JwksFetcher().fetch(URI)).rejects.toThrow(FetchError);

    stubFetch(() => Promise.reject(new Error('The operation was aborted due to timeout')));
    await expect(new JwksFetcher().fetch(URI)).rejects.toThrow('aborted due to timeout');
  });
});
