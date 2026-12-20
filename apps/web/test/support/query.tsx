import { QueryClientProvider } from '@tanstack/react-query';
import type { RenderOptions } from '@testing-library/react';
import { render } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';

import { createQueryClient } from '@/lib/query-client';

/** The app's query client (fresh per test) without retries, so failures show at once. */
function testQueryClient() {
  const client = createQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retry: false } });
  return client;
}

/** Wrapper for renderHook / render: a React Query provider with a fresh cache. */
export function queryWrapper(): (props: { children: ReactNode }) => ReactElement {
  const client = testQueryClient();
  return function QueryWrapper({ children }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

/** `render` inside a React Query provider with a fresh cache. */
export function renderWithQuery(ui: ReactElement, options?: RenderOptions) {
  return render(ui, { wrapper: queryWrapper(), ...options });
}
