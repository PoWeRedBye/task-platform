import { ApiError } from '@/lib/api-client';

export type LoadState = 'loading' | 'ready' | 'error';

interface QueryLike {
  data: unknown;
  error: unknown;
  isError: boolean;
  isFetching: boolean;
}

/**
 * What a section shows for a query: its data once loaded (also while refetching), the error once
 * a fetch failed, and loading otherwise (a retry after an error shows loading again).
 */
export function loadStateOf(query: QueryLike): LoadState {
  if (query.data !== undefined) return 'ready';
  if (query.isError && !query.isFetching) return 'error';
  return 'loading';
}

/** A message safe to show: the ApiError's own, or the fallback for anything else. */
export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}
