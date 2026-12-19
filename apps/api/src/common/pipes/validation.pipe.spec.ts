import type { ArgumentMetadata, BadRequestException } from '@nestjs/common';

import { CreateTaskRequestDto } from '../../dto/request/create-task.request.dto.js';
import { AppValidationPipe, toValidationIssues } from './validation.pipe.js';

const body: ArgumentMetadata = { type: 'body', metatype: CreateTaskRequestDto };

async function rejection(value: unknown): Promise<unknown> {
  try {
    await new AppValidationPipe().transform(value, body);
  } catch (error) {
    return (error as BadRequestException).getResponse();
  }
  throw new Error('expected a validation error');
}

describe('AppValidationPipe', () => {
  it('returns a DTO instance with the trimmed title and strips unknown properties', async () => {
    const result = await new AppValidationPipe().transform(
      { title: '  Plan  ', extra: true },
      body,
    );
    expect(result).toBeInstanceOf(CreateTaskRequestDto);
    expect(result).toEqual({ title: 'Plan' });
  });

  it.each([
    ['empty', { title: '' }, 'Title must not be empty'],
    ['whitespace only', { title: '   ' }, 'Title must not be empty'],
    ['not a string', { title: 5 }, 'Title must be a string'],
    ['too long', { title: 'x'.repeat(201) }, 'Title must be at most 200 characters'],
  ])('rejects a %s title with the API error shape', async (_label, value, message) => {
    await expect(rejection(value)).resolves.toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Validation failed',
      issues: expect.arrayContaining([{ path: 'title', message }]) as unknown,
    });
  });

  it.each([
    ['an array', [{ title: 'x' }]],
    ['a string', 'title'],
    ['null', null],
  ])('rejects %s as a request body', async (_label, value) => {
    await expect(rejection(value)).resolves.toMatchObject({
      issues: [{ path: '', message: 'Request body must be a JSON object' }],
    });
  });

  it('leaves non-body arguments without a DTO class untouched', async () => {
    await expect(
      new AppValidationPipe().transform('raw', { type: 'query', metatype: String }),
    ).resolves.toBe('raw');
  });
});

describe('toValidationIssues', () => {
  it('flattens nested errors into dotted paths', () => {
    expect(
      toValidationIssues([
        {
          property: 'task',
          constraints: { isObject: 'task must be an object' },
          children: [{ property: 'title', constraints: { isString: 'bad' }, children: [] }],
        },
      ]),
    ).toEqual([
      { path: 'task', message: 'task must be an object' },
      { path: 'task.title', message: 'bad' },
    ]);
  });
});
