import { act, renderHook, waitFor } from '@testing-library/react';

import { AuthError } from '@/lib/auth';

import { deferred } from '@test/support/fixtures';
import { queryWrapper } from '@test/support/query';

import { useAuthAction } from './use-auth-action';

function renderAction(action: (input: string) => Promise<unknown>) {
  return renderHook(() => useAuthAction(action), { wrapper: queryWrapper() });
}

describe('useAuthAction', () => {
  it('runs the action and reports it done', async () => {
    const action = jest.fn().mockResolvedValue(undefined);
    const { result } = renderAction(action);

    await expect(act(() => result.current.run('input'))).resolves.toBe('done');

    expect(action).toHaveBeenCalledWith('input', expect.anything());
    expect(result.current.error).toBeNull();
  });

  it('is pending while the action runs and ignores a second run meanwhile', async () => {
    const reply = deferred();
    const action = jest.fn().mockReturnValue(reply.promise);
    const { result } = renderAction(action);

    let first: Promise<unknown> = Promise.resolve();
    let second: Promise<unknown> = Promise.resolve();
    act(() => {
      first = result.current.run('a');
      second = result.current.run('b');
    });
    await waitFor(() => {
      expect(result.current.pending).toBe(true);
    });
    await expect(second).resolves.toBe('ignored');

    reply.resolve();
    await act(async () => {
      await expect(first).resolves.toBe('done');
    });
    expect(action).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(result.current.pending).toBe(false);
    });
  });

  it('returns and keeps an AuthError, and clears it on reset', async () => {
    const failure = new AuthError('Incorrect email or password.');
    const { result } = renderAction(jest.fn().mockRejectedValue(failure));

    await expect(act(() => result.current.run('x'))).resolves.toBe(failure);
    await waitFor(() => {
      expect(result.current.error).toBe(failure);
    });

    act(() => {
      result.current.reset();
    });
    await waitFor(() => {
      expect(result.current.error).toBeNull();
    });
  });

  it('turns any other failure into a safe message', async () => {
    const { result } = renderAction(jest.fn().mockRejectedValue(new Error('internal detail')));

    const outcome = await act(() => result.current.run('x'));

    expect(outcome).toEqual(new AuthError('Something went wrong. Please try again.'));
    await waitFor(() => {
      expect(result.current.error?.message).toBe('Something went wrong. Please try again.');
    });
  });
});
