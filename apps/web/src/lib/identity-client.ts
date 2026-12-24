import createClient from 'openapi-fetch';

import type {
  GroupDto,
  IdentityPaths,
  InvitationDto,
  MemberDto,
  ProfileDto,
  ReceivedInvitationDto,
} from '@task-platform/api-types-generator';

import type { ClientAuth } from '@/lib/api-client';
import { createSender, trimTrailingSlashes } from '@/lib/api-client';

const IDENTITY_URL = process.env.NEXT_PUBLIC_IDENTITY_URL ?? 'http://localhost:3002';

export interface IdentityClient {
  /** The signed-in user and their group (null when in none). */
  getProfile(signal?: AbortSignal): Promise<ProfileDto>;
  listReceivedInvitations(signal?: AbortSignal): Promise<ReceivedInvitationDto[]>;
  acceptInvitation(invitationId: string): Promise<GroupDto>;
  declineInvitation(invitationId: string): Promise<void>;
  createGroup(name: string): Promise<GroupDto>;
  deleteGroup(groupId: string): Promise<void>;
  listMembers(groupId: string, signal?: AbortSignal): Promise<MemberDto[]>;
  /** Removes a member (admin), or leaves the group with the caller's own user id. */
  removeMember(groupId: string, userId: string): Promise<void>;
  listInvitations(groupId: string, signal?: AbortSignal): Promise<InvitationDto[]>;
  invite(groupId: string, email: string): Promise<InvitationDto>;
  revokeInvitation(groupId: string, invitationId: string): Promise<void>;
}

/** Typed client of the identity service (groups, members, invitations), signed in as the user. */
export function createIdentityClient(auth: ClientAuth): IdentityClient {
  const client = createClient<IdentityPaths>({
    baseUrl: trimTrailingSlashes(IDENTITY_URL),
    // Resolved per request, not captured once, so the global fetch can be replaced (tests).
    fetch: (request) => fetch(request),
  });
  const send = createSender(auth);
  const group = (groupId: string) => ({ path: { groupId } });

  return {
    getProfile: async (signal) => (await send((init) => client.GET('/me', init), signal)).data,
    listReceivedInvitations: async (signal) =>
      (await send((init) => client.GET('/me/invitations', init), signal)).data,
    acceptInvitation: async (invitationId) =>
      (
        await send((init) =>
          client.POST('/me/invitations/{invitationId}/accept', {
            ...init,
            params: { path: { invitationId } },
          }),
        )
      ).data,
    declineInvitation: async (invitationId) => {
      await send((init) =>
        client.DELETE('/me/invitations/{invitationId}', {
          ...init,
          params: { path: { invitationId } },
        }),
      );
    },
    createGroup: async (name) =>
      (await send((init) => client.POST('/groups', { ...init, body: { name } }))).data,
    deleteGroup: async (groupId) => {
      await send((init) => client.DELETE('/groups/{groupId}', { ...init, params: group(groupId) }));
    },
    listMembers: async (groupId, signal) =>
      (
        await send(
          (init) => client.GET('/groups/{groupId}/members', { ...init, params: group(groupId) }),
          signal,
        )
      ).data,
    removeMember: async (groupId, userId) => {
      await send((init) =>
        client.DELETE('/groups/{groupId}/members/{userId}', {
          ...init,
          params: { path: { groupId, userId } },
        }),
      );
    },
    listInvitations: async (groupId, signal) =>
      (
        await send(
          (init) =>
            client.GET('/groups/{groupId}/invitations', { ...init, params: group(groupId) }),
          signal,
        )
      ).data,
    invite: async (groupId, email) =>
      (
        await send((init) =>
          client.POST('/groups/{groupId}/invitations', {
            ...init,
            params: group(groupId),
            body: { email },
          }),
        )
      ).data,
    revokeInvitation: async (groupId, invitationId) => {
      await send((init) =>
        client.DELETE('/groups/{groupId}/invitations/{invitationId}', {
          ...init,
          params: { path: { groupId, invitationId } },
        }),
      );
    },
  };
}
