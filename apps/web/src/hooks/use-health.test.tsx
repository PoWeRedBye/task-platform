import { act, renderHook, waitFor } from '@testing-library/react';

import type { ApiClient } from '@/lib/api-client';

import { useHealth } from './use-health';

describe('useHealth', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('polls while the page is visible and reflects recovery', async () => {
    jest.useFakeTimers();
    const getHealth = jest
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue({ status: 'ok', uptime: 5 });
    const client = { getHealth } as unknown as ApiClient;

    const { result, unmount } = renderHook(() => useHealth(client, 1000));
    await waitFor(() => expect(result.current).toBe('offline'));

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await waitFor(() => expect(result.current).toBe('online'));
    expect(getHealth).toHaveBeenCalledTimes(2);

    unmount();
    jest.advanceTimersByTime(5000);
    expect(getHealth).toHaveBeenCalledTimes(2);
  });
});
