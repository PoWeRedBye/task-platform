import { act, renderHook, waitFor } from '@testing-library/react';

import { ApiError } from '@/lib/api-client';

import {
  fakeIdentityClient,
  makeGroup,
  makeProfile,
  makeReceivedInvitation,
} from '@test/support/fixtures';
import { queryWrapper } from '@test/support/query';

import { useProfile } from './use-profile';
import { useReceivedInvitations } from './use-received-invitations';

const alpha = makeReceivedInvitation('i1', 'Alpha');
const beta = makeReceivedInvitation('i2', 'Beta');
const invitations = [alpha, beta];

/** Both hooks in one cache, so the effect of accepting on the profile is visible. */
async function loaded(client = fakeIdentityClient()) {
  const hook = renderHook(
    () => ({
      received: useReceivedInvitations(client, 'user-ann'),
      profile: useProfile(client, 'user-ann'),
    }),
    { wrapper: queryWrapper() },
  );
  await waitFor(() => {
    expect(hook.result.current.received.state).not.toBe('loading');
  });
  return hook;
}

describe('useReceivedInvitations', () => {
  it('loads the invitations', async () => {
    const client = fakeIdentityClient({
      listReceivedInvitations: jest.fn().mockResolvedValue(invitations),
    });
    const { result } = await loaded(client);
    expect(result.current.received).toMatchObject({ state: 'ready', invitations, error: null });
  });

  it('reports a load error', async () => {
    const client = fakeIdentityClient({
      listReceivedInvitations: jest.fn().mockRejectedValue(new Error('boom')),
    });
    const { result } = await loaded(client);
    expect(result.current.received).toMatchObject({
      state: 'error',
      error: 'Could not load invitations.',
    });
    act(() => {
      result.current.received.reload();
    });
    expect(client.listReceivedInvitations).toHaveBeenCalledTimes(2);
  });

  it('accepting removes the invitation, shows the group and refetches everything', async () => {
    const group = makeGroup({ isAdmin: false });
    const client = fakeIdentityClient({
      listReceivedInvitations: jest.fn().mockResolvedValue(invitations),
      acceptInvitation: jest.fn().mockResolvedValue(group),
    });
    const { result } = await loaded(client);
    client.listReceivedInvitations.mockResolvedValue([beta]);
    client.getProfile.mockResolvedValue(makeProfile(group));

    await act(() => result.current.received.accept('i1'));

    expect(client.acceptInvitation).toHaveBeenCalledWith('i1');
    await waitFor(() => {
      expect(result.current.received.invitations).toEqual([beta]);
      expect(result.current.profile.profile?.group).toEqual(group);
    });
    expect(client.getProfile).toHaveBeenCalledTimes(2);
  });

  it('declining removes the invitation; a failure is passed to the caller', async () => {
    const client = fakeIdentityClient({
      listReceivedInvitations: jest.fn().mockResolvedValue(invitations),
    });
    const { result } = await loaded(client);
    client.listReceivedInvitations.mockResolvedValue([alpha]);

    await act(() => result.current.received.decline('i2'));
    await waitFor(() => {
      expect(result.current.received.invitations).toEqual([alpha]);
    });

    client.declineInvitation.mockRejectedValue(new ApiError('Invitation not found', 404));
    await expect(act(() => result.current.received.decline('i1'))).rejects.toThrow(
      'Invitation not found',
    );
  });
});
