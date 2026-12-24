import { ReceivedInvitationResponseDto } from './received-invitation.response.dto.js';

describe('ReceivedInvitationResponseDto.fromDomain', () => {
  it('keeps the group and inviter and serialises the date', () => {
    expect(
      ReceivedInvitationResponseDto.fromDomain({
        id: 'i1',
        groupId: 'g1',
        groupName: 'Team',
        invitedByEmail: 'a@example.test',
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
      }),
    ).toEqual({
      id: 'i1',
      groupId: 'g1',
      groupName: 'Team',
      invitedByEmail: 'a@example.test',
      createdAt: '2026-12-01T10:00:00.000Z',
    });
  });
});
