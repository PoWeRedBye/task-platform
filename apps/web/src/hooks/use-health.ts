'use client';

import { useEffect, useState } from 'react';

import { publicApiClient } from '@/lib/api-client';

export type HealthState = 'checking' | 'online' | 'offline';

const POLL_INTERVAL_MS = 30_000;

/** Polls GET /health while the page is visible. */
export function useHealth(): HealthState {
  const [health, setHealth] = useState<HealthState>('checking');

  useEffect(() => {
    let controller = new AbortController();

    const check = () => {
      controller.abort();
      controller = new AbortController();
      const { signal } = controller;
      publicApiClient
        .getHealth(signal)
        .then(() => {
          // Any 2xx answer means the API is up; errors reject.
          if (!signal.aborted) setHealth('online');
        })
        .catch(() => {
          if (!signal.aborted) setHealth('offline');
        });
    };

    check();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') check();
    }, POLL_INTERVAL_MS);

    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, []);

  return health;
}
