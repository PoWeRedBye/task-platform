import { BadRequestException } from '@nestjs/common';
import { createTaskSchema } from '@task-platform/shared';

import { ZodValidationPipe } from './zod-validation.pipe.js';

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(createTaskSchema);

  it('returns the parsed (trimmed) value for valid input', () => {
    expect(pipe.transform({ title: '  Ship it ' })).toEqual({ title: 'Ship it' });
  });

  it('throws BadRequestException with field-level issues for invalid input', () => {
    expect.assertions(2);
    try {
      pipe.transform({ title: '' });
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getResponse()).toEqual({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Validation failed',
        issues: [{ path: 'title', message: 'Title must not be empty' }],
      });
    }
  });

  it('rejects a missing body', () => {
    expect(() => pipe.transform(undefined)).toThrow(BadRequestException);
  });
});
