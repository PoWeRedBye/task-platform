// zod/mini: same validation semantics as zod, but tree-shakable functions instead of methods,
// so the Lambda bundle does not load all of zod on cold start (~400 KiB less to parse).
import * as z from 'zod/mini';

const booleanFromString = z.pipe(
  z.enum(['true', 'false']),
  z.transform((value) => value === 'true'),
);

const integer = (min: number, max: number) =>
  z.pipe(z.coerce.number(), z.int().check(z.minimum(min), z.maximum(max)));

const envSchema = z.object({
  NODE_ENV: z._default(z.enum(['development', 'test', 'production']), 'development'),
  PORT: z._default(integer(1, 65535), 3000),
  DATABASE_URL: z.string({ error: 'DATABASE_URL is required' }).check(
    z.regex(/^mongodb(\+srv)?:\/\//, {
      error: 'DATABASE_URL must be a MongoDB connection string',
    }),
  ),
  /** Comma-separated list of allowed browser origins. Only used by the local HTTP server. */
  CORS_ORIGINS: z.pipe(
    z._default(z.string(), 'http://localhost:3001'),
    z.transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
  ),
  LOG_LEVEL: z._default(z.enum(['debug', 'info', 'warn', 'error']), 'info'),
  /** Upper bound on rows returned by GET /tasks, protects memory and response size. */
  TASKS_LIST_LIMIT: z._default(integer(1, 10_000), 1000),
  /** Emits Prisma query timings at debug level when true. */
  PRISMA_LOG_QUERIES: z._default(booleanFromString, false),
});

export type AppConfig = z.infer<typeof envSchema>;
export type LogLevel = AppConfig['LOG_LEVEL'];

export const APP_CONFIG = Symbol('APP_CONFIG');

export class InvalidConfigError extends Error {
  constructor(issues: string[]) {
    super(`Invalid configuration: ${issues.join('; ')}`);
    this.name = 'InvalidConfigError';
  }
}

/** Parses and validates process environment once at startup; fails fast on bad config. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    // Report variable names and reasons only: never echo values, they may be secrets.
    throw new InvalidConfigError(
      result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  return result.data;
}
