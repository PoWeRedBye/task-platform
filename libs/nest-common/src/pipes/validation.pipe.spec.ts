import type { ArgumentMetadata, BadRequestException } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsNotEmpty, IsObject, IsString, MaxLength, ValidateNested } from 'class-validator';

import { AppValidationPipe } from './validation.pipe.js';

class CreateTaskRequestDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @MaxLength(200, { message: 'Title must be at most 200 characters' })
  @IsNotEmpty({ message: 'Title must not be empty' })
  @IsString({ message: 'Title must be a string' })
  title!: string;
}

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

describe('AppValidationPipe with nested objects', () => {
  class TitleDto {
    @IsString({ message: 'Title must be a string' })
    title!: string;
  }

  class WrapperDto {
    @ValidateNested()
    @Type(() => TitleDto)
    @IsObject({ message: 'task must be an object' })
    task!: TitleDto;
  }

  it('reports nested fields with dotted paths', async () => {
    const pipe = new AppValidationPipe();
    const error: unknown = await pipe
      .transform({ task: { title: 5 } }, { type: 'body', metatype: WrapperDto })
      .catch((cause: unknown) => cause);

    expect((error as BadRequestException).getResponse()).toMatchObject({
      issues: [{ path: 'task.title', message: 'Title must be a string' }],
    });
  });
});
