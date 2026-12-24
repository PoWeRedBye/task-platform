import { Test } from '@nestjs/testing';

import { JsonLogger } from '@task-platform/nest-common';

import { InMemoryGroupsRepository } from '../test/support/fakes.js';
import { TEST_ENV } from '../test/support/test-env.js';
import { AppModule } from './app.module.js';
import { loadConfig } from './env-config.js';
import { GroupsRepository } from './repository/index.js';
import { buildOpenApiDocument } from './swagger.js';

describe('buildOpenApiDocument', () => {
  it('describes every endpoint and its DTO schemas', async () => {
    const config = loadConfig(TEST_ENV);
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(config, new JsonLogger('error'))],
    })
      .overrideProvider(GroupsRepository)
      .useValue(new InMemoryGroupsRepository())
      .compile();
    const app = moduleRef.createNestApplication({ logger: false });

    const document = buildOpenApiDocument(app);
    await app.close();

    expect(document.info.title).toBe('Task Platform Identity');
    expect(Object.keys(document.paths).sort((a, b) => a.localeCompare(b))).toEqual([
      '/groups',
      '/groups/{groupId}',
      '/groups/{groupId}/invitations',
      '/groups/{groupId}/invitations/{invitationId}',
      '/groups/{groupId}/members',
      '/groups/{groupId}/members/{userId}',
      '/health',
      '/me',
      '/me/invitations',
      '/me/invitations/{invitationId}',
      '/me/invitations/{invitationId}/accept',
    ]);
    expect(
      Object.keys(document.components?.schemas ?? {}).sort((a, b) => a.localeCompare(b)),
    ).toEqual([
      'ApiErrorResponseDto',
      'CreateGroupRequestDto',
      'CreateInvitationRequestDto',
      'GroupResponseDto',
      'HealthResponseDto',
      'HealthStatus',
      'InvitationResponseDto',
      'MemberResponseDto',
      'ProfileResponseDto',
      'ReceivedInvitationResponseDto',
      'ValidationIssueDto',
    ]);
  });
});
