import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import {
  AccessTokenVerifier,
  DatabaseUnavailableError,
  IdentityProviderUnavailableError,
  JsonLogger,
  configureApp,
} from '@task-platform/nest-common';
import { FakeAccessTokenVerifier, captureLogs } from '@task-platform/nest-common/testing';

import { AppModule } from '../../src/app.module.js';
import { loadConfig } from '../../src/env-config.js';
import { GroupsRepository } from '../../src/repository/index.js';
import { UserDirectory } from '../../src/services/index.js';
import { FakeUserDirectory, InMemoryGroupsRepository } from '../support/fakes.js';
import { TEST_ENV } from '../support/test-env.js';

// User ids are UUIDs, like Cognito `sub`s; each user's address is `<id>@example.test`.
const ALICE = '00000000-0000-4000-8000-00000000000a';
const BOB = '00000000-0000-4000-8000-00000000000b';
const CAROL = '00000000-0000-4000-8000-00000000000c';
const emailOf = (id: string) => `${id}@example.test`;
const MISSING_ID = '0194f000-0000-7000-8000-ffffffffffff';
const ANY_DATE: unknown = expect.any(String);

interface GroupBody {
  id: string;
  name: string;
  isAdmin: boolean;
}
interface InvitationBody {
  id: string;
  email: string;
}

/**
 * Full HTTP stack (routing, validation, guard, filters) with the repository and the user pool
 * replaced by fakes: no database and no Cognito.
 */
describe('identity (e2e, in-memory repository)', () => {
  let app: NestExpressApplication;
  let repository: InMemoryGroupsRepository;
  let users: FakeUserDirectory;
  let verifier: FakeAccessTokenVerifier;

  beforeEach(async () => {
    repository = new InMemoryGroupsRepository();
    users = new FakeUserDirectory();
    verifier = new FakeAccessTokenVerifier();
    captureLogs();
    const logger = new JsonLogger('info');

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(loadConfig(TEST_ENV), logger)],
    })
      .overrideProvider(GroupsRepository)
      .useValue(repository)
      .overrideProvider(UserDirectory)
      .useValue(users)
      .overrideProvider(AccessTokenVerifier)
      .useValue(verifier)
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
      logger: false,
    });
    configureApp(app, logger);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  /** Requests as a signed-in user (the fake verifier accepts `test.<id>` tokens). */
  const as = (user: string) =>
    request.agent(app.getHttpServer()).set('authorization', `Bearer test.${user}`);

  async function createGroup(admin = ALICE, name = 'Platform team'): Promise<GroupBody> {
    const response = await as(admin).post('/groups').send({ name }).expect(201);
    return response.body as GroupBody;
  }

  async function invite(groupId: string, email: string, admin = ALICE): Promise<InvitationBody> {
    const response = await as(admin)
      .post(`/groups/${groupId}/invitations`)
      .send({ email })
      .expect(201);
    return response.body as InvitationBody;
  }

  async function join(groupId: string, user: string): Promise<void> {
    const invitation = await invite(groupId, emailOf(user));
    await as(user).post(`/me/invitations/${invitation.id}/accept`).expect(200);
  }

  describe('GET /me', () => {
    it('returns the caller with their email address and no group', async () => {
      const response = await as(ALICE).get('/me').expect(200);
      expect(response.body).toEqual({ id: ALICE, email: emailOf(ALICE), group: null });
    });

    it('requires a token', async () => {
      const response = await request(app.getHttpServer()).get('/me').expect(401);
      expect(response.body).toEqual({
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Authentication required',
      });
    });

    it('is 403 when the email address is not verified', async () => {
      users.unverified.add(`test.${ALICE}`);
      const response = await as(ALICE).get('/me').expect(403);
      expect(response.body).toMatchObject({ message: 'Confirm your email address first' });
    });

    it('is 503 when the user pool or the database cannot be reached', async () => {
      users.failWith = new IdentityProviderUnavailableError();
      await as(ALICE).get('/me').expect(503);
      users.failWith = undefined;
      repository.failWith = new DatabaseUnavailableError();
      const response = await as(ALICE).get('/me').expect(503);
      expect(response.body).toEqual({
        statusCode: 503,
        error: 'Service Unavailable',
        message: 'Service temporarily unavailable',
      });
    });
  });

  describe('groups', () => {
    it('creates a group with the creator as admin and shows it in the profile', async () => {
      const group = await createGroup(ALICE, '  Platform team  ');

      expect(group).toEqual({
        id: expect.any(String) as unknown,
        name: 'Platform team',
        isAdmin: true,
        createdAt: expect.any(String) as unknown,
      });
      const me = await as(ALICE).get('/me').expect(200);
      expect(me.body).toMatchObject({ group: { id: group.id, isAdmin: true } });
    });

    it('rejects an invalid name', async () => {
      const response = await as(ALICE).post('/groups').send({ name: '   ' }).expect(400);
      expect(response.body).toMatchObject({
        issues: [{ path: 'name', message: 'Name must not be empty' }],
      });
    });

    it('refuses a second group for the same user', async () => {
      await createGroup();
      const response = await as(ALICE).post('/groups').send({ name: 'Another' }).expect(409);
      expect(response.body).toEqual({
        statusCode: 409,
        error: 'Conflict',
        message: 'You are already in a group',
      });
    });

    it('lists members with the admin flag, for members only', async () => {
      const group = await createGroup();
      await join(group.id, BOB);

      const response = await as(BOB).get(`/groups/${group.id}/members`).expect(200);
      expect(response.body).toEqual([
        { userId: ALICE, email: emailOf(ALICE), isAdmin: true, joinedAt: ANY_DATE },
        { userId: BOB, email: emailOf(BOB), isAdmin: false, joinedAt: ANY_DATE },
      ]);
      await as(CAROL).get(`/groups/${group.id}/members`).expect(404);
    });

    it('rejects malformed ids with 400', async () => {
      const response = await as(ALICE).get('/groups/not-a-uuid/members').expect(400);
      expect(response.body).toMatchObject({
        issues: [{ path: 'groupId', message: 'Group id must be a UUID' }],
      });
    });

    it('lets the admin delete the group with its members and invitations', async () => {
      const group = await createGroup();
      await join(group.id, BOB);
      await invite(group.id, emailOf(CAROL));

      await as(BOB).delete(`/groups/${group.id}`).expect(403);
      await as(ALICE).delete(`/groups/${group.id}`).expect(204);

      expect((await as(BOB).get('/me').expect(200)).body).toMatchObject({ group: null });
      expect((await as(CAROL).get('/me/invitations').expect(200)).body).toEqual([]);
      await as(ALICE).delete(`/groups/${group.id}`).expect(404);
    });
  });

  describe('invitations', () => {
    it('lets the invitee see, accept and join the group', async () => {
      const group = await createGroup();
      const invitation = await invite(group.id, `  ${emailOf(BOB).toUpperCase()} `);
      expect(invitation).toMatchObject({ email: emailOf(BOB) });

      const received = await as(BOB).get('/me/invitations').expect(200);
      expect(received.body).toEqual([
        {
          id: invitation.id,
          groupId: group.id,
          groupName: 'Platform team',
          invitedByEmail: emailOf(ALICE),
          createdAt: ANY_DATE,
        },
      ]);

      const accepted = await as(BOB).post(`/me/invitations/${invitation.id}/accept`).expect(200);
      expect(accepted.body).toMatchObject({ id: group.id, isAdmin: false });
      expect((await as(BOB).get('/me/invitations').expect(200)).body).toEqual([]);
      expect((await as(ALICE).get(`/groups/${group.id}/invitations`).expect(200)).body).toEqual([]);
    });

    it('does not show or accept an invitation addressed to someone else', async () => {
      const group = await createGroup();
      const invitation = await invite(group.id, emailOf(BOB));

      expect((await as(CAROL).get('/me/invitations').expect(200)).body).toEqual([]);
      await as(CAROL).post(`/me/invitations/${invitation.id}/accept`).expect(404);
      await as(CAROL).delete(`/me/invitations/${invitation.id}`).expect(404);
    });

    it('lets the invitee decline', async () => {
      const group = await createGroup();
      const invitation = await invite(group.id, emailOf(BOB));

      await as(BOB).delete(`/me/invitations/${invitation.id}`).expect(204);
      await as(BOB).post(`/me/invitations/${invitation.id}/accept`).expect(404);
    });

    it('refuses to accept while already in a group', async () => {
      const group = await createGroup();
      await createGroup(BOB, 'Bob team');
      const invitation = await invite(group.id, emailOf(BOB));

      const response = await as(BOB).post(`/me/invitations/${invitation.id}/accept`).expect(409);
      expect(response.body).toMatchObject({
        message: 'Leave your current group before joining another one',
      });
    });

    it('allows only the admin to invite, list and revoke', async () => {
      const group = await createGroup();
      await join(group.id, BOB);
      const invitation = await invite(group.id, emailOf(CAROL));

      await as(BOB)
        .post(`/groups/${group.id}/invitations`)
        .send({ email: 'x@example.test' })
        .expect(403);
      await as(BOB).get(`/groups/${group.id}/invitations`).expect(403);
      await as(BOB).delete(`/groups/${group.id}/invitations/${invitation.id}`).expect(403);
      await as(CAROL).get(`/groups/${group.id}/invitations`).expect(404);

      const list = await as(ALICE).get(`/groups/${group.id}/invitations`).expect(200);
      expect(list.body).toEqual([
        { id: invitation.id, email: emailOf(CAROL), createdAt: ANY_DATE },
      ]);
      await as(ALICE).delete(`/groups/${group.id}/invitations/${invitation.id}`).expect(204);
      await as(ALICE).delete(`/groups/${group.id}/invitations/${invitation.id}`).expect(404);
    });

    it('refuses duplicates: a member or an address already invited', async () => {
      const group = await createGroup();
      await invite(group.id, emailOf(BOB));

      const own = await as(ALICE)
        .post(`/groups/${group.id}/invitations`)
        .send({ email: emailOf(ALICE) })
        .expect(409);
      expect(own.body).toMatchObject({ message: 'This person is already a member' });
      const again = await as(ALICE)
        .post(`/groups/${group.id}/invitations`)
        .send({ email: emailOf(BOB) })
        .expect(409);
      expect(again.body).toMatchObject({ message: 'This email address is already invited' });
    });

    it('stops at 50 members and invitations together', async () => {
      const group = await createGroup();
      for (let n = 1; n < 50; n += 1) await invite(group.id, `person${String(n)}@example.test`);

      const response = await as(ALICE)
        .post(`/groups/${group.id}/invitations`)
        .send({ email: 'one-too-many@example.test' })
        .expect(409);
      expect(response.body).toMatchObject({
        message: 'A group has at most 50 members and invitations',
      });
    });

    it('rejects an invalid address', async () => {
      const group = await createGroup();
      const response = await as(ALICE)
        .post(`/groups/${group.id}/invitations`)
        .send({ email: 'not an email' })
        .expect(400);
      expect(response.body).toMatchObject({
        issues: [{ path: 'email', message: 'Email must be a valid email address' }],
      });
    });

    it('answers 404 for an unknown invitation id', async () => {
      await as(BOB).post(`/me/invitations/${MISSING_ID}/accept`).expect(404);
    });
  });

  describe('members', () => {
    it('lets a member leave, but not the admin', async () => {
      const group = await createGroup();
      await join(group.id, BOB);

      const admin = await as(ALICE).delete(`/groups/${group.id}/members/${ALICE}`).expect(409);
      expect(admin.body).toMatchObject({
        message: 'The group admin cannot leave the group: delete the group instead',
      });
      await as(BOB).delete(`/groups/${group.id}/members/${BOB}`).expect(204);
      expect((await as(BOB).get('/me').expect(200)).body).toMatchObject({ group: null });
    });

    it('lets only the admin remove someone else', async () => {
      const group = await createGroup();
      await join(group.id, BOB);
      await join(group.id, CAROL);

      await as(BOB).delete(`/groups/${group.id}/members/${CAROL}`).expect(403);
      await as(BOB).delete(`/groups/${group.id}/members/${ALICE}`).expect(403);
      await as(ALICE).delete(`/groups/${group.id}/members/${CAROL}`).expect(204);
      await as(ALICE).delete(`/groups/${group.id}/members/${CAROL}`).expect(404);
    });
  });

  it('rejects tokens the verifier does not accept', async () => {
    await request(app.getHttpServer()).get('/me').set('authorization', 'Bearer forged').expect(401);
    verifier.failWith = new IdentityProviderUnavailableError();
    await as(ALICE).get('/me').expect(503);
  });
});
