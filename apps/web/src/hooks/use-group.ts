'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  GroupDto,
  InvitationDto,
  MemberDto,
  ProfileDto,
} from '@task-platform/api-types-generator';

import { identityKey, profileKey } from '@/hooks/use-profile';
import { ApiError } from '@/lib/api-client';
import type { IdentityClient } from '@/lib/identity-client';
import type { LoadState } from '@/lib/query-state';
import { errorMessage, loadStateOf } from '@/lib/query-state';

interface ListResult<T> {
  items: T[];
  state: LoadState;
  error: string | null;
  reload: () => void;
}

interface UseGroupResult {
  members: ListResult<MemberDto>;
  /** Pending invitations; only loaded for the admin. */
  invitations: ListResult<InvitationDto>;
  invite: (email: string) => Promise<InvitationDto>;
  revoke: (invitationId: string) => Promise<void>;
  removeMember: (userId: string) => Promise<void>;
  /** Leaves the group (members) or deletes it (the admin). */
  exit: () => Promise<void>;
}

/** Ignores 404: someone else already did it, so the desired state is reached. */
async function unlessGone(action: Promise<void>): Promise<void> {
  try {
    await action;
  } catch (cause) {
    if (!(cause instanceof ApiError && cause.status === 404)) throw cause;
  }
}

/** The signed-in user's group: members, the admin's pending invitations, and changes to them. */
export function useGroup(client: IdentityClient, userId: string, group: GroupDto): UseGroupResult {
  const queryClient = useQueryClient();
  const membersKey = [...identityKey(userId), 'members', group.id] as const;
  const invitationsKey = [...identityKey(userId), 'invitations', group.id] as const;

  const membersQuery = useQuery({
    queryKey: membersKey,
    queryFn: ({ signal }) => client.listMembers(group.id, signal),
  });
  const invitationsQuery = useQuery({
    queryKey: invitationsKey,
    queryFn: ({ signal }) => client.listInvitations(group.id, signal),
    enabled: group.isAdmin,
  });

  const invite = useMutation({
    mutationFn: (email: string) => client.invite(group.id, email),
    onSuccess: (created) => {
      queryClient.setQueryData<InvitationDto[]>(invitationsKey, (current) =>
        current ? [...current, created] : current,
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: invitationsKey }),
  });

  const revoke = useMutation({
    mutationFn: (invitationId: string) =>
      unlessGone(client.revokeInvitation(group.id, invitationId)),
    onSuccess: (_result, invitationId) => {
      queryClient.setQueryData<InvitationDto[]>(invitationsKey, (current) =>
        current?.filter((invitation) => invitation.id !== invitationId),
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: invitationsKey }),
  });

  const removeMember = useMutation({
    mutationFn: (memberId: string) => unlessGone(client.removeMember(group.id, memberId)),
    onSuccess: (_result, memberId) => {
      queryClient.setQueryData<MemberDto[]>(membersKey, (current) =>
        current?.filter((member) => member.userId !== memberId),
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: membersKey }),
  });

  const exit = useMutation({
    mutationFn: () =>
      group.isAdmin ? client.deleteGroup(group.id) : client.removeMember(group.id, userId),
    // Out of the group: the profile shows no group at once, then everything is refetched.
    onSuccess: () => {
      queryClient.setQueryData<ProfileDto>(profileKey(userId), (current) =>
        current ? { ...current, group: null } : current,
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: identityKey(userId) }),
  });

  return {
    members: listResult(membersQuery, 'Could not load the members.'),
    invitations: listResult(invitationsQuery, 'Could not load the invitations.'),
    invite: invite.mutateAsync,
    revoke: revoke.mutateAsync,
    removeMember: removeMember.mutateAsync,
    exit: () => exit.mutateAsync(),
  };
}

function listResult<T>(
  query: {
    data: T[] | undefined;
    error: unknown;
    isError: boolean;
    isFetching: boolean;
    refetch: () => Promise<unknown>;
  },
  fallback: string,
): ListResult<T> {
  const state = loadStateOf(query);
  return {
    items: query.data ?? [],
    state,
    error: state === 'error' ? errorMessage(query.error, fallback) : null,
    reload: () => {
      void query.refetch();
    },
  };
}
