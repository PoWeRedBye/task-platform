import { act, renderHook, waitFor } from '@testing-library/react';

import { ApiError } from '@/lib/api-client';

import { fakeIdentityClient, makeGroup, makeProfile } from '@test/support/fixtures';
import { queryWrapper } from '@test/support/query';

import { useProfile } from './use-profile';

async function loaded(client = fakeIdentityClient()) {
  const hook = renderHook(() => useProfile(client, 'user-ann'), { wrapper: queryWrapper() });
  await waitFor(() => {
    expect(hook.result.current.state).not.toBe('loading');
  });
  return hook;
}

describe('useProfile', () => {
  it('loads the profile', async () => {
    const { result } = await loaded();
    expect(result.current).toMatchObject({ state: 'ready', profile: makeProfile(), error: null });
  });

  it('reports a load error and retries on reload', async () => {
    const client = fakeIdentityClient({
      getProfile: jest
        .fn()
        .mockRejectedValueOnce(new ApiError('Cannot reach the server.', null))
        .mockResolvedValue(makeProfile()),
    });
    const { result } = await loaded(client);
    expect(result.current).toMatchObject({ state: 'error', error: 'Cannot reach the server.' });

    act(() => {
      result.current.reload();
    });
    await waitFor(() => {
      expect(result.current.state).toBe('ready');
    });
  });

  it('shows a created group at once and refetches the profile', async () => {
    const group = makeGroup();
    const client = fakeIdentityClient({ createGroup: jest.fn().mockResolvedValue(group) });
    const { result } = await loaded(client);
    client.getProfile.mockResolvedValue(makeProfile(group));

    await act(() => result.current.createGroup('Platform team'));

    expect(client.createGroup).toHaveBeenCalledWith('Platform team');
    await waitFor(() => {
      expect(result.current.profile?.group).toEqual(group);
    });
    expect(client.getProfile).toHaveBeenCalledTimes(2);
  });
});
