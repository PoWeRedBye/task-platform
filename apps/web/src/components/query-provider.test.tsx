import type { QueryClient } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';

import { QueryProvider } from './query-provider';

const seen: QueryClient[] = [];

/** Records the client it gets and shows whether it carries the app defaults. */
function CacheProbe() {
  const client = useQueryClient();
  seen.push(client);
  const appDefaults = client.getDefaultOptions().queries?.refetchOnWindowFocus === false;
  return <p>{appDefaults ? 'app cache' : 'other cache'}</p>;
}

beforeEach(() => {
  seen.length = 0;
});

describe('QueryProvider', () => {
  it('gives its children the app query client', () => {
    render(
      <QueryProvider>
        <CacheProbe />
      </QueryProvider>,
    );
    expect(screen.getByText('app cache')).toBeInTheDocument();
  });

  it('keeps the same client across re-renders', () => {
    const { rerender } = render(
      <QueryProvider>
        <CacheProbe />
      </QueryProvider>,
    );
    rerender(
      <QueryProvider>
        <CacheProbe />
      </QueryProvider>,
    );
    expect(seen.length).toBeGreaterThan(1);
    expect(new Set(seen).size).toBe(1);
  });
});
