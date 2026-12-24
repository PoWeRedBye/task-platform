'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import type {
  GroupDto,
  ProfileDto,
  ReceivedInvitationDto,
} from '@task-platform/api-types-generator';

import { identityKey, profileKey } from '@/hooks/use-profile';
import type { IdentityClient } from '@/lib/identity-client';
import type { LoadState } from '@/lib/query-state';
import { errorMessage, loadStateOf } from '@/lib/query-state';

interface UseReceivedInvitationsResult {
  invitations: ReceivedInvitationDto[];
  state: LoadState;
  error: string | null;
  reload: () => void;
  accept: (invitationId: string) => Promise<GroupDto>;
  decline: (invitationId: string) => Promise<void>;
}

const receivedKey = (userId: string) => [...identityKey(userId), 'received'] as const;

/** Invitations addressed to the signed-in user, and accepting or declining them. */
export function useReceivedInvitations(
  client: IdentityClient,
  userId: string,
): UseReceivedInvitationsResult {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: receivedKey(userId),
    queryFn: ({ signal }) => client.listReceivedInvitations(signal),
  });

  const withoutInvitation = (invitationId: string) => {
    queryClient.setQueryData<ReceivedInvitationDto[]>(receivedKey(userId), (current) =>
      current?.filter((invitation) => invitation.id !== invitationId),
    );
  };

  const accept = useMutation({
    mutationFn: (invitationId: string) => client.acceptInvitation(invitationId),
    onSuccess: (group, invitationId) => {
      withoutInvitation(invitationId);
      queryClient.setQueryData<ProfileDto>(profileKey(userId), (current) =>
        current ? { ...current, group } : current,
      );
    },
    // Joining changes the profile and the member lists: refetch everything of this user.
    onSettled: () => queryClient.invalidateQueries({ queryKey: identityKey(userId) }),
  });

  const decline = useMutation({
    mutationFn: (invitationId: string) => client.declineInvitation(invitationId),
    onSuccess: (_result, invitationId) => {
      withoutInvitation(invitationId);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: receivedKey(userId) }),
  });

  const { refetch } = query;
  const reload = useCallback(() => {
    void refetch();
  }, [refetch]);
  const state = loadStateOf(query);

  return {
    invitations: query.data ?? [],
    state,
    error: state === 'error' ? errorMessage(query.error, 'Could not load invitations.') : null,
    reload,
    accept: accept.mutateAsync,
    decline: decline.mutateAsync,
  };
}
