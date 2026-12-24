import { act, renderHook, waitFor } from '@testing-library/react';

import type { GroupDto } from '@task-platform/api-types-generator';

import { ApiError } from '@/lib/api-client';

import {
  fakeIdentityClient,
  makeGroup,
  makeInvitation,
  makeMember,
  makeProfile,
} from '@test/support/fixtures';
import { queryWrapper } from '@test/support/query';

import { useGroup } from './use-group';
import { useProfile } from './use-profile';

const admin = makeMember('user-ann', 'ann@example.com', true);
const bob = makeMember('user-bob', 'bob@example.com');
const pending = makeInvitation('i1', 'carol@example.com');

async function loaded(group: GroupDto, client = fakeIdentityClient()) {
  client.getProfile.mockResolvedValue(makeProfile(group));
  const hook = renderHook(
    () => ({ team: useGroup(client, 'user-ann', group), profile: useProfile(client, 'user-ann') }),
    { wrapper: queryWrapper() },
  );
  await waitFor(() => {
    expect(hook.result.current.team.members.state).not.toBe('loading');
    expect(hook.result.current.profile.state).toBe('ready');
  });
  return hook;
}

describe('useGroup', () => {
  it('loads members and, for the admin, pending invitations', async () => {
    const client = fakeIdentityClient({
      listMembers: jest.fn().mockResolvedValue([admin, bob]),
      listInvitations: jest.fn().mockResolvedValue([pending]),
    });
    const { result } = await loaded(makeGroup(), client);

    await waitFor(() => {
      expect(result.current.team.invitations.state).toBe('ready');
    });
    expect(result.current.team.members.items).toEqual([admin, bob]);
    expect(result.current.team.invitations.items).toEqual([pending]);
    expect(client.listMembers).toHaveBeenCalledWith('group-1', expect.any(AbortSignal));
  });

  it('does not ask for invitations as a member', async () => {
    const client = fakeIdentityClient();
    await loaded(makeGroup({ isAdmin: false }), client);
    expect(client.listInvitations).not.toHaveBeenCalled();
  });

  it('reports a member load error and retries', async () => {
    const client = fakeIdentityClient({
      listMembers: jest.fn().mockRejectedValue(new ApiError('Group not found', 404)),
    });
    const { result } = await loaded(makeGroup(), client);

    expect(result.current.team.members).toMatchObject({ state: 'error', error: 'Group not found' });
    act(() => {
      result.current.team.members.reload();
    });
    expect(client.listMembers).toHaveBeenCalledTimes(2);
  });

  it('adds an invitation and removes a revoked one (also when it was already gone)', async () => {
    const created = makeInvitation('i2', 'dave@example.com');
    const client = fakeIdentityClient({
      listInvitations: jest.fn().mockResolvedValue([pending]),
      invite: jest.fn().mockResolvedValue(created),
      revokeInvitation: jest.fn().mockRejectedValue(new ApiError('Invitation not found', 404)),
    });
    const { result } = await loaded(makeGroup(), client);
    await waitFor(() => {
      expect(result.current.team.invitations.state).toBe('ready');
    });

    client.listInvitations.mockResolvedValue([pending, created]);
    await act(() => result.current.team.invite('dave@example.com'));
    expect(client.invite).toHaveBeenCalledWith('group-1', 'dave@example.com');
    await waitFor(() => {
      expect(result.current.team.invitations.items).toEqual([pending, created]);
    });

    client.listInvitations.mockResolvedValue([created]);
    await act(() => result.current.team.revoke('i1'));
    await waitFor(() => {
      expect(result.current.team.invitations.items).toEqual([created]);
    });
  });

  it('passes other revoke failures to the caller', async () => {
    const client = fakeIdentityClient({
      revokeInvitation: jest.fn().mockRejectedValue(new ApiError('Offline', null)),
    });
    const { result } = await loaded(makeGroup(), client);
    await expect(act(() => result.current.team.revoke('i1'))).rejects.toThrow('Offline');
  });

  it('removes a member from the list', async () => {
    const client = fakeIdentityClient({ listMembers: jest.fn().mockResolvedValue([admin, bob]) });
    const { result } = await loaded(makeGroup(), client);
    client.listMembers.mockResolvedValue([admin]);

    await act(() => result.current.team.removeMember('user-bob'));

    expect(client.removeMember).toHaveBeenCalledWith('group-1', 'user-bob');
    await waitFor(() => {
      expect(result.current.team.members.items).toEqual([admin]);
    });
  });

  it.each([
    ['the admin deletes the group', makeGroup(), 'deleteGroup'],
    ['a member leaves', makeGroup({ isAdmin: false }), 'removeMember'],
  ] as const)('exit: %s and the profile shows no group', async (_label, group, call) => {
    const client = fakeIdentityClient();
    const { result } = await loaded(group, client);
    client.getProfile.mockResolvedValue(makeProfile());

    await act(() => result.current.team.exit());

    expect(client[call]).toHaveBeenCalled();
    if (call === 'removeMember')
      expect(client.removeMember).toHaveBeenCalledWith('group-1', 'user-ann');
    await waitFor(() => {
      expect(result.current.profile.profile?.group).toBeNull();
    });
  });
});
