import { act, renderHook, waitFor } from '@testing-library/react';

import type { HealthResponse } from '@task-platform/api-types-generator';

import { publicApiClient } from '@/lib/api-client';

import { deferred, healthy } from '@test/support/fixtures';
import { queryWrapper } from '@test/support/query';

import { useHealth } from './use-health';

jest.mock('@/lib/api-client', () => ({ publicApiClient: { getHealth: jest.fn() } }));

const getHealth = jest.mocked(publicApiClient.getHealth);

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
}

describe('useHealth', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    getHealth.mockReset();
    setVisibility('visible');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('starts as checking and becomes online when the API answers', async () => {
    getHealth.mockResolvedValue(healthy);
    const { result } = renderHook(() => useHealth(), { wrapper: queryWrapper() });

    expect(result.current).toBe('checking');
    await waitFor(() => {
      expect(result.current).toBe('online');
    });
  });

  it('polls every 30 seconds and reflects recovery', async () => {
    getHealth.mockRejectedValueOnce(new Error('down')).mockResolvedValue(healthy);
    const { result } = renderHook(() => useHealth(), { wrapper: queryWrapper() });
    await waitFor(() => {
      expect(result.current).toBe('offline');
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(result.current).toBe('online');
    expect(getHealth).toHaveBeenCalledTimes(2);
  });

  it('does not poll while the page is hidden', async () => {
    getHealth.mockResolvedValue(healthy);
    renderHook(() => useHealth(), { wrapper: queryWrapper() });
    setVisibility('hidden');

    await act(async () => {
      await jest.advanceTimersByTimeAsync(90_000);
    });
    expect(getHealth).toHaveBeenCalledTimes(1);
  });

  it('stops polling and ignores late answers after unmount', async () => {
    const answer = deferred<HealthResponse>();
    getHealth.mockImplementation(() => answer.promise);
    const { result, unmount } = renderHook(() => useHealth(), { wrapper: queryWrapper() });

    unmount();
    answer.resolve(healthy);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(getHealth).toHaveBeenCalledTimes(1);
    expect(result.current).toBe('checking');
  });
});
