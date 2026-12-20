'use client';

import { useQuery } from '@tanstack/react-query';

import { publicApiClient } from '@/lib/api-client';

export type HealthState = 'checking' | 'online' | 'offline';

const POLL_INTERVAL_MS = 30_000;

/** Polls GET /health every 30 s while the page is visible (React Query pauses hidden tabs). */
export function useHealth(): HealthState {
  const { isPending, isError } = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => publicApiClient.getHealth(signal),
    refetchInterval: POLL_INTERVAL_MS,
    // An offline API should show as offline now, not after a retry.
    retry: false,
  });

  if (isPending) return 'checking';
  // Any 2xx answer means the API is up; errors reject.
  return isError ? 'offline' : 'online';
}
