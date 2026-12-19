import { z } from 'zod';

const booleanFromString = z.enum(['true', 'false']).transform((value) => value === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z
    .string({ error: 'DATABASE_URL is required' })
    .regex(/^mongodb(\+srv)?:\/\//, { error: 'DATABASE_URL must be a MongoDB connection string' }),
  /** Comma-separated list of allowed browser origins. Only used by the local HTTP server. */
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3001')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  /** Upper bound on rows returned by GET /tasks, protects memory and response size. */
  TASKS_LIST_LIMIT: z.coerce.number().int().min(1).max(10_000).default(1000),
  /** Emits Prisma query timings at debug level when true. */
  PRISMA_LOG_QUERIES: booleanFromString.default(false),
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
