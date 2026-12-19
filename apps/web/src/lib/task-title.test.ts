import { TASK_TITLE_MAX_LENGTH } from '@task-platform/api-types-generator';

import { checkTaskTitle } from './task-title';

describe('checkTaskTitle', () => {
  it('trims the title', () => {
    expect(checkTaskTitle('  Buy milk ')).toEqual({ ok: true, title: 'Buy milk' });
  });

  it.each(['', '   '])('rejects %j as empty', (raw) => {
    expect(checkTaskTitle(raw)).toEqual({ ok: false, error: 'Title must not be empty' });
  });

  it('uses the limit from the generated API contract', () => {
    expect(TASK_TITLE_MAX_LENGTH).toBe(200);
    expect(checkTaskTitle('x'.repeat(TASK_TITLE_MAX_LENGTH)).ok).toBe(true);
    expect(checkTaskTitle('x'.repeat(TASK_TITLE_MAX_LENGTH + 1))).toEqual({
      ok: false,
      error: 'Title must be at most 200 characters',
    });
  });
});
