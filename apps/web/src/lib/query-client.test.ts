import { ApiError } from '@/lib/api-client';

import { createQueryClient } from './query-client';

function retryOf(): (failureCount: number, error: Error) => boolean {
  const retry = createQueryClient().getDefaultOptions().queries?.retry;
  if (typeof retry !== 'function') throw new Error('expected a retry function');
  return retry;
}

describe('createQueryClient', () => {
  it.each([
    ['a network failure', new ApiError('Cannot reach the server.', null)],
    ['a 5xx answer', new ApiError('The server had a problem.', 503)],
  ])('retries %s once', (_case, error) => {
    const retry = retryOf();
    expect(retry(0, error)).toBe(true);
    expect(retry(1, error)).toBe(false);
  });

  it.each([
    ['a 401', new ApiError('Your session has expired.', 401)],
    ['a 404', new ApiError('Not found', 404)],
    ['an unexpected error', new Error('boom')],
  ])('does not retry %s', (_case, error) => {
    expect(retryOf()(0, error)).toBe(false);
  });

  it('does not refetch on focus or reconnect and never retries mutations', () => {
    const defaults = createQueryClient().getDefaultOptions();
    expect(defaults.queries).toMatchObject({
      staleTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    });
    expect(defaults.mutations?.retry).toBe(false);
  });

  it('creates an independent cache every time', () => {
    const first = createQueryClient();
    first.setQueryData(['tasks', 'user-ann'], []);
    expect(createQueryClient().getQueryData(['tasks', 'user-ann'])).toBeUndefined();
  });
});
