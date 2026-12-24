import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { InvitationIdRequestDto } from './invitation-id.request.dto.js';

const VALID = { invitationId: '0194b26e-0a6a-72cb-8c87-2127ed902000' };

function messages(params: Record<string, unknown>): string[] {
  return validateSync(plainToInstance(InvitationIdRequestDto, { ...VALID, ...params })).flatMap(
    (error) => Object.values(error.constraints ?? {}),
  );
}

describe('InvitationIdRequestDto', () => {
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
