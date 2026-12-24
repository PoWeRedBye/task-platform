import { MemberResponseDto } from './member.response.dto.js';

describe('MemberResponseDto.fromDomain', () => {
  it('marks the admin and serialises the joining date', () => {
    const member = {
      userId: 'u1',
      email: 'a@example.test',
      joinedAt: new Date('2026-12-01T10:00:00.000Z'),
    };
    expect(MemberResponseDto.fromDomain(member, 'u1')).toEqual({
      userId: 'u1',
      email: 'a@example.test',
      isAdmin: true,
      joinedAt: '2026-12-01T10:00:00.000Z',
    });
    expect(MemberResponseDto.fromDomain(member, 'u2')).toMatchObject({ isAdmin: false });
  });
});
