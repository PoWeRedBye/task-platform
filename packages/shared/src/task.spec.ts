import { createTaskSchema, TASK_TITLE_MAX_LENGTH } from './task.js';

describe('createTaskSchema', () => {
  it('accepts a valid title and trims surrounding whitespace', () => {
    const result = createTaskSchema.safeParse({ title: '  Write docs  ' });
    expect(result.success).toBe(true);
    expect(result.data).toEqual({ title: 'Write docs' });
  });

  it.each([
    ['empty string', { title: '' }],
    ['whitespace only', { title: '   \n\t ' }],
    ['missing title', {}],
    ['non-string title', { title: 42 }],
    ['null title', { title: null }],
    ['too long title', { title: 'a'.repeat(TASK_TITLE_MAX_LENGTH + 1) }],
  ])('rejects %s', (_label, input) => {
    expect(createTaskSchema.safeParse(input).success).toBe(false);
  });

  it('accepts a title of exactly the maximum length', () => {
    const title = 'a'.repeat(TASK_TITLE_MAX_LENGTH);
    expect(createTaskSchema.safeParse({ title }).success).toBe(true);
  });

  it('strips unknown properties', () => {
    const result = createTaskSchema.safeParse({ title: 'x', admin: true });
    expect(result.data).toEqual({ title: 'x' });
  });
});
