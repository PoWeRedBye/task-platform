import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { encodeTaskCursor } from '../../common/pagination/index.js';
import { ListTasksRequestDto } from './list-tasks.request.dto.js';

/** Query values arrive as strings, as from a URL. */
function parse(query: Record<string, string>) {
  const dto = plainToInstance(ListTasksRequestDto, query);
  const messages = validateSync(dto, { stopAtFirstError: true }).flatMap((error) =>
    Object.values(error.constraints ?? {}),
  );
  return { dto, messages };
}

const cursor = {
  createdAt: new Date('2026-12-21T10:00:00.000Z'),
  id: '01946b26-e0a6-7a2c-8bc8-72127ed90200',
};

describe('ListTasksRequestDto', () => {
  it('defaults to the first page of the default size', () => {
    const { dto, messages } = parse({});

    expect(messages).toEqual([]);
    expect(dto.toQuery()).toEqual({ limit: 20, after: null });
  });

  it('accepts a limit and a cursor issued by the API', () => {
    const { dto, messages } = parse({ limit: '5', cursor: encodeTaskCursor(cursor) });

    expect(messages).toEqual([]);
    expect(dto.toQuery()).toEqual({ limit: 5, after: cursor });
  });

  it.each([
    ['0', 'limit must be at least 1'],
    ['101', 'limit must not be greater than 100'],
    ['2.5', 'limit must be a whole number'],
    ['many', 'limit must be a whole number'],
  ])('rejects limit %j', (limit, message) => {
    expect(parse({ limit }).messages).toEqual([message]);
  });

  it('rejects a cursor the API did not issue', () => {
    expect(parse({ cursor: 'forged' }).messages).toEqual([
      'cursor is not a page cursor issued by this API',
    ]);
  });
});
