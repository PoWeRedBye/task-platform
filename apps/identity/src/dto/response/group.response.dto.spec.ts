import { GroupResponseDto } from './group.response.dto.js';

const group = {
  id: 'g1',
  name: 'Team',
  adminId: 'admin-1',
  createdAt: new Date('2026-12-01T10:00:00.000Z'),
};

describe('GroupResponseDto.fromDomain', () => {
  it('tells the admin they are the admin and serialises the date', () => {
    expect(GroupResponseDto.fromDomain(group, 'admin-1')).toEqual({
      id: 'g1',
      name: 'Team',
      isAdmin: true,
      createdAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('tells other members they are not', () => {
    expect(GroupResponseDto.fromDomain(group, 'member-1')).toMatchObject({ isAdmin: false });
  });
});
