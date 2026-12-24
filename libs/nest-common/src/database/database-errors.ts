import { DatabaseUnavailableError } from '../errors/index.js';

/**
 * Prisma error codes that mean "cannot use the database right now" (checked with the pg adapter:
 * a refused connection or unknown host is P1001, wrong credentials P1000): authentication failed,
 * server unreachable, timed out, operation timed out, connection closed, pool timeout.
 */
const CONNECTIVITY_ERROR_CODES = new Set(['P1000', 'P1001', 'P1002', 'P1008', 'P1017', 'P2024']);

/**
 * Runs a Prisma operation and turns "the database cannot be reached" into
 * DatabaseUnavailableError (→ 503). Errors are recognised by name and code because every service
 * has its own generated Prisma client with its own error classes.
 */
export async function withDatabaseErrors<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (isConnectivityError(error)) throw new DatabaseUnavailableError({ cause: error });
    throw error;
  }
}

function isConnectivityError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'PrismaClientInitializationError') return true;
  return (
    error.name === 'PrismaClientKnownRequestError' &&
    'code' in error &&
    typeof error.code === 'string' &&
    CONNECTIVITY_ERROR_CODES.has(error.code)
  );
}
