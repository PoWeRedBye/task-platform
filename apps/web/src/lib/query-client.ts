import { QueryClient } from '@tanstack/react-query';

import { ApiError } from '@/lib/api-client';

/** One retry, and only for failures a retry can fix. */
const MAX_RETRIES = 1;

/**
 * Retries only network failures and 5xx answers. A 4xx (validation, 401 after a failed renewal,
 * 404) gives the same answer again, and every retry is a paid Lambda invocation.
 */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRIES) return false;
  if (!(error instanceof ApiError)) return false;
  return error.status === null || error.status >= 500;
}

/**
 * Query client for one page load. Data is not refetched on window focus or reconnect: the API is
 * billed per request, and the only other writer of a user's tasks is the user.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        staleTime: Infinity,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      mutations: { retry: false },
    },
  });
}
