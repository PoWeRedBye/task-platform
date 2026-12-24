'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import type { GroupDto, ProfileDto } from '@task-platform/api-types-generator';

import type { IdentityClient } from '@/lib/identity-client';
import type { LoadState } from '@/lib/query-state';
import { errorMessage, loadStateOf } from '@/lib/query-state';

interface UseProfileResult {
  profile: ProfileDto | null;
  state: LoadState;
  error: string | null;
  reload: () => void;
  createGroup: (name: string) => Promise<GroupDto>;
}

/** Root of every identity query of a user: invalidated as a whole when their group changes. */
export const identityKey = (userId: string) => ['identity', userId] as const;
export const profileKey = (userId: string) => [...identityKey(userId), 'profile'] as const;

/** The signed-in user's profile (with their group), and creating a group. */
export function useProfile(client: IdentityClient, userId: string): UseProfileResult {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: profileKey(userId),
    queryFn: ({ signal }) => client.getProfile(signal),
  });

  const create = useMutation({
    mutationFn: (name: string) => client.createGroup(name),
    // Show the new group at once; the refetch then brings everything else up to date.
    onSuccess: (group) => {
      queryClient.setQueryData<ProfileDto>(profileKey(userId), (current) =>
        current ? { ...current, group } : current,
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: identityKey(userId) }),
  });

  const { refetch } = query;
  const reload = useCallback(() => {
    void refetch();
  }, [refetch]);
  const state = loadStateOf(query);

  return {
    profile: query.data ?? null,
    state,
    error: state === 'error' ? errorMessage(query.error, 'Could not load your team.') : null,
    reload,
    createGroup: create.mutateAsync,
  };
}
