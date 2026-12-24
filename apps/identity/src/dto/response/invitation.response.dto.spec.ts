import { InvitationResponseDto } from './invitation.response.dto.js';

describe('InvitationResponseDto.fromDomain', () => {
  it('serialises the date', () => {
    expect(
      InvitationResponseDto.fromDomain({
        id: 'i1',
        email: 'b@example.test',
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
      }),
    ).toEqual({ id: 'i1', email: 'b@example.test', createdAt: '2026-12-01T10:00:00.000Z' });
  });
});
