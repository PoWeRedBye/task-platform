import { decodeTaskCursor, encodeTaskCursor } from './task-cursor.js';

const cursor = { createdAt: new Date('2026-12-21T10:00:00.123Z'), id: '6b26e0a6a2cbc872127ed902' };

function encodeRaw(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

describe('task cursor', () => {
  it('round-trips a cursor through an opaque base64url string', () => {
    const encoded = encodeTaskCursor(cursor);

    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeTaskCursor(encoded)).toEqual(cursor);
  });

  it.each([
    ['not base64url', 'a+b/c='],
    ['not JSON', Buffer.from('nope').toString('base64url')],
    ['not a pair', encodeRaw(['2026-12-21T10:00:00.123Z'])],
    ['an object', encodeRaw({ createdAt: '2026-12-21T10:00:00.123Z', id: cursor.id })],
    ['a malformed id', encodeRaw(['2026-12-21T10:00:00.123Z', 'not-an-id'])],
    ['an id of another type', encodeRaw(['2026-12-21T10:00:00.123Z', 5])],
    ['an invalid date', encodeRaw(['yesterday', cursor.id])],
    ['a date not in ISO form', encodeRaw(['2026-12-21', cursor.id])],
    ['an overlong value', 'a'.repeat(101)],
    ['an empty value', ''],
  ])('rejects %s', (_case, value) => {
    expect(decodeTaskCursor(value)).toBeNull();
  });
});
