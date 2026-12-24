import type { Request, Route } from '@playwright/test';

import type {
  GroupDto,
  InvitationDto,
  MemberDto,
  ReceivedInvitationDto,
} from '@task-platform/api-types-generator';

/** The signed-in user of the fake backend (the `sub` of its tokens) and their email address. */
const USER_ID = 'e2e-user';

/** State of the fake identity service; tests read and steer it. */
export interface FakeIdentity {
  /** The user's group as the service shows it to them (isAdmin: they created it), or null. */
  group: GroupDto | null;
  /** Members of `group`, the user included. */
  members: MemberDto[];
  /** Invitations of `group` that are not accepted yet. */
  invitations: InvitationDto[];
  /** Invitations to other groups addressed to the user. */
  received: ReceivedInvitationDto[];
  /** Writes received, as `POST /groups/<id>/invitations` etc. */
  writes: string[];
  /** Answer writes only after this many milliseconds, like a slow network. */
  writeDelayMs: number;
}

type Reply = (route: Route, status: number, body?: unknown) => Promise<void>;

const notFound = { statusCode: 404, error: 'Not Found', message: 'Not found' };
const forbidden = {
  statusCode: 403,
  error: 'Forbidden',
  message: 'Only the group admin can do this',
};
const conflict = (message: string) => ({ statusCode: 409, error: 'Conflict', message });
const GROUP_PATH = /^\/groups\/([^/]+)(?:\/(members|invitations)(?:\/([^/]+))?)?$/;

/**
 * The identity service's routes, with the same rules for one user: one group at a time, the
 * creator is the admin, invitations by email.
 */
export function fakeIdentity(email: string, reply: Reply) {
  const state: FakeIdentity = {
    group: null,
    members: [],
    invitations: [],
    received: [],
    writes: [],
    writeDelayMs: 0,
  };
  let created = 0;
  const now = () => new Date().toISOString();

  function join(group: GroupDto): GroupDto {
    state.group = group;
    state.members = [{ userId: USER_ID, email, isAdmin: group.isAdmin, joinedAt: now() }];
    state.invitations = [];
    return group;
  }

  function leave(route: Route): Promise<void> {
    state.group = null;
    state.members = [];
    state.invitations = [];
    return reply(route, 204);
  }

  function me(route: Route, method: string, path: string): Promise<void> {
    if (path === '/me' && method === 'GET') {
      return reply(route, 200, { id: USER_ID, email, group: state.group });
    }
    if (path === '/me/invitations' && method === 'GET') return reply(route, 200, state.received);
    const [, id, accept] = /^\/me\/invitations\/([^/]+)(\/accept)?$/.exec(path) ?? [];
    const invitation = state.received.find((item) => item.id === id);
    if (!invitation) return reply(route, 404, notFound);
    if (accept && state.group) return reply(route, 409, conflict('Leave your current group first'));
    state.received = state.received.filter((item) => item !== invitation);
    if (!accept) return reply(route, 204);
    const { groupId, groupName, createdAt } = invitation;
    return reply(route, 200, join({ id: groupId, name: groupName, isAdmin: false, createdAt }));
  }

  function createGroup(route: Route, request: Request): Promise<void> {
    if (state.group) return reply(route, 409, conflict('You are already in a group'));
    const { name } = request.postDataJSON() as { name: string };
    created += 1;
    const id = `group-${String(created)}`;
    return reply(route, 201, join({ id, name, isAdmin: true, createdAt: now() }));
  }

  function invite(route: Route, request: Request): Promise<void> {
    const { email: invited } = request.postDataJSON() as { email: string };
    if (state.invitations.some((item) => item.email === invited)) {
      return reply(route, 409, conflict('This email address is already invited'));
    }
    const invitation = { id: `invitation-${String(Date.now())}`, email: invited, createdAt: now() };
    state.invitations.push(invitation);
    return reply(route, 201, invitation);
  }

  /** What only the admin may do: delete the group, remove members, manage invitations. */
  function adminAction(route: Route, request: Request, target: string): Promise<void> {
    const [collection, itemId] = target.split(' ');
    switch (`${request.method()} ${collection ?? ''}`) {
      case 'DELETE group':
        return leave(route);
      case 'DELETE members':
        state.members = state.members.filter((member) => member.userId !== itemId);
        return reply(route, 204);
      case 'GET invitations':
        return reply(route, 200, state.invitations);
      case 'POST invitations':
        return invite(route, request);
      case 'DELETE invitations':
        state.invitations = state.invitations.filter((item) => item.id !== itemId);
        return reply(route, 204);
      default:
        return reply(route, 404, notFound);
    }
  }

  function groups(route: Route, request: Request, path: string): Promise<void> {
    const method = request.method();
    if (path === '/groups' && method === 'POST') return createGroup(route, request);
    const [, groupId, collection = 'group', itemId = ''] = GROUP_PATH.exec(path) ?? [];
    const group = state.group;
    if (!group || group.id !== groupId) return reply(route, 404, notFound);
    if (collection === 'members' && method === 'GET') return reply(route, 200, state.members);
    if (!group.isAdmin) {
      const leaving = collection === 'members' && method === 'DELETE' && itemId === USER_ID;
      return leaving ? leave(route) : reply(route, 403, forbidden);
    }
    return adminAction(route, request, `${collection} ${itemId}`);
  }

  /** Answers one authenticated request to the identity service. */
  async function handle(route: Route, request: Request): Promise<void> {
    const method = request.method();
    const path = new URL(request.url()).pathname;
    if (method !== 'GET') {
      state.writes.push(`${method} ${path}`);
      await new Promise((resolve) => setTimeout(resolve, state.writeDelayMs));
    }
    return path.startsWith('/me') ? me(route, method, path) : groups(route, request, path);
  }

  return { state, handle };
}
