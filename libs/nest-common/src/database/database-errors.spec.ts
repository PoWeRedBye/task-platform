import { DatabaseUnavailableError } from '../errors/index.js';
import { withDatabaseErrors } from './database-errors.js';

/** Same name and code as the error classes of a generated Prisma client. */
function prismaError(name: string, code?: string): Error {
  const error = new Error('prisma failed');
  error.name = name;
  return code ? Object.assign(error, { code }) : error;
}

describe('withDatabaseErrors', () => {
  it('returns the result of the operation', async () => {
    await expect(withDatabaseErrors(() => Promise.resolve(42))).resolves.toBe(42);
  });

  it.each(['P1000', 'P1001', 'P1002', 'P1008', 'P1017', 'P2024'])(
    'maps connectivity code %s to DatabaseUnavailableError with the cause kept',
    async (code) => {
      const cause = prismaError('PrismaClientKnownRequestError', code);
      const error: unknown = await withDatabaseErrors(() => Promise.reject(cause)).catch(
        (thrown: unknown) => thrown,
      );
      expect(error).toBeInstanceOf(DatabaseUnavailableError);
      expect((error as Error).cause).toBe(cause);
    },
  );

  it('maps a client that cannot initialise to DatabaseUnavailableError', async () => {
    await expect(
      withDatabaseErrors(() => Promise.reject(prismaError('PrismaClientInitializationError'))),
    ).rejects.toBeInstanceOf(DatabaseUnavailableError);
  });

  it.each([
    ['a unique violation', prismaError('PrismaClientKnownRequestError', 'P2002')],
    ['a known error without a code', prismaError('PrismaClientKnownRequestError')],
    ['another error', new TypeError('bug')],
  ])('rethrows %s unchanged', async (_label, error) => {
    await expect(withDatabaseErrors(() => Promise.reject(error))).rejects.toBe(error);
  });
});
