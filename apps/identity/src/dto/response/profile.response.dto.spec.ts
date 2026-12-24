import { ProfileResponseDto } from './profile.response.dto.js';

describe('ProfileResponseDto.fromDomain', () => {
  it('includes the group as seen by the user', () => {
    const group = {
      id: 'g1',
      name: 'Team',
      adminId: 'u1',
      createdAt: new Date('2026-12-01T10:00:00.000Z'),
    };
    expect(ProfileResponseDto.fromDomain({ id: 'u1', email: 'a@example.test', group })).toEqual({
      id: 'u1',
      email: 'a@example.test',
      group: { id: 'g1', name: 'Team', isAdmin: true, createdAt: '2026-12-01T10:00:00.000Z' },
    });
  });

  it('keeps a missing group as null', () => {
    expect(
      ProfileResponseDto.fromDomain({ id: 'u1', email: 'a@example.test', group: null }),
    ).toEqual({ id: 'u1', email: 'a@example.test', group: null });
  });
});
