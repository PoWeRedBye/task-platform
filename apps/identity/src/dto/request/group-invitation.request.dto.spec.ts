import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { GroupInvitationRequestDto } from './group-invitation.request.dto.js';

const VALID = {
  groupId: '0194b26e-0a6a-72cb-8c87-2127ed902000',
  invitationId: '6f1c2d3e-4b5a-4c6d-8e7f-8091a2b3c4d5',
};

function messages(params: Record<string, unknown>): string[] {
  return validateSync(plainToInstance(GroupInvitationRequestDto, { ...VALID, ...params })).flatMap(
    (error) => Object.values(error.constraints ?? {}),
  );
}

describe('GroupInvitationRequestDto', () => {
  it('accepts UUIDs', () => {
    expect(messages({})).toEqual([]);
  });

  it.each(['abc', '0194b26e-0a6a-72cb-8c87-2127ed90200z', ''])(
    'rejects invitationId %j',
    (value) => {
      expect(messages({ invitationId: value })).toEqual(['Invitation id must be a UUID']);
    },
  );
});
