'use client';

import { useEffect, useState } from 'react';

import type { ApiClient } from '@/lib/api-client';

export type HealthState = 'checking' | 'online' | 'offline';

export const HEALTH_POLL_INTERVAL_MS = 30_000;

/** Polls GET /health while the page is visible. */
export function useHealth(client: ApiClient, intervalMs = HEALTH_POLL_INTERVAL_MS): HealthState {
  const [health, setHealth] = useState<HealthState>('checking');

  useEffect(() => {
    let controller = new AbortController();

    const check = () => {
      controller.abort();
      controller = new AbortController();
      const { signal } = controller;
      client
        .getHealth(signal)
        .then((result) => {
          if (!signal.aborted) setHealth(result.status === 'ok' ? 'online' : 'offline');
        })
        .catch(() => {
          if (!signal.aborted) setHealth('offline');
        });
    };

    check();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') check();
    }, intervalMs);

    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [client, intervalMs]);

  return health;
}
