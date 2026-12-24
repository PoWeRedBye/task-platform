import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { GroupIdRequestDto } from './group-id.request.dto.js';

const VALID = { groupId: '0194b26e-0a6a-72cb-8c87-2127ed902000' };

function messages(params: Record<string, unknown>): string[] {
  return validateSync(plainToInstance(GroupIdRequestDto, { ...VALID, ...params })).flatMap(
    (error) => Object.values(error.constraints ?? {}),
  );
}

describe('GroupIdRequestDto', () => {
  it('accepts UUIDs', () => {
    expect(messages({})).toEqual([]);
  });

  it.each(['abc', '0194b26e-0a6a-72cb-8c87-2127ed90200z', ''])('rejects groupId %j', (value) => {
    expect(messages({ groupId: value })).toEqual(['Group id must be a UUID']);
  });
});
