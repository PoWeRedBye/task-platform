import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { TaskIdRequestDto } from './task-id.request.dto.js';

function messages(id: unknown): string[] {
  return validateSync(plainToInstance(TaskIdRequestDto, { id })).flatMap((error) =>
    Object.values(error.constraints ?? {}),
  );
}

describe('TaskIdRequestDto', () => {
  it.each(['0194b26e-0a6a-72cb-8c87-2127ed902000', '6f1c2d3e-4b5a-4c6d-8e7f-8091a2b3c4d5'])(
    'accepts the UUID %s',
    (id) => {
      expect(messages(id)).toEqual([]);
    },
  );

  it.each(['abc', '6b26e0a6a2cbc872127ed902', '0194b26e-0a6a-72cb-8c87-2127ed90200z', ''])(
    'rejects %j',
    (id) => {
      expect(messages(id)).toEqual(['Task id must be a UUID']);
    },
  );
});
