import { TaskResponseDto } from './task.response.dto.js';

describe('TaskResponseDto.fromDomain', () => {
  it('serialises createdAt as an ISO 8601 string', () => {
    expect(
      TaskResponseDto.fromDomain({
        id: 'a1',
        title: 'One',
        createdAt: new Date('2026-02-03T04:05:06.000Z'),
      }),
    ).toEqual({ id: 'a1', title: 'One', createdAt: '2026-02-03T04:05:06.000Z' });
  });
});
