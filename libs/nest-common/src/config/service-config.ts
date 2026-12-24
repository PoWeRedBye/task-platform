// zod/mini: same validation semantics as zod, with tree-shakable functions instead of methods.
import * as z from 'zod/mini';

const booleanFromString = z.pipe(
  z.enum(['true', 'false']),
  z.transform((value) => value === 'true'),
);

const integer = (min: number, max: number) =>
  z.pipe(z.coerce.number(), z.int().check(z.minimum(min), z.maximum(max)));

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Environment of a backend service. Every service reads the same variables; only the default port differs. */
const serviceEnvSchema = (defaultPort: number) =>
  z.object({
    PORT: z._default(integer(1, 65535), defaultPort),
    DATABASE_URL: z.string({ error: 'DATABASE_URL is required' }).check(
      z.regex(/^postgres(ql)?:\/\//, {
        error: 'DATABASE_URL must be a PostgreSQL connection string',
      }),
    ),
    /** Comma-separated list of allowed browser origins. */
    CORS_ORIGINS: z.pipe(
      z._default(z.string(), 'http://localhost:3001'),
      z.transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter((origin) => origin.length > 0),
      ),
    ),
    /**
     * Issuer of access tokens: the user pool URL, `<endpoint>/<user pool id>`. Locally cognito-local
     * (http://localhost:9229/local_taskplatform); for AWS https://cognito-idp.<region>.amazonaws.com/<pool id>.
     * Its JWKS is read from `<issuer>/.well-known/jwks.json`. Not a secret.
     */
    COGNITO_ISSUER: z.string({ error: 'COGNITO_ISSUER is required' }).check(
      z.regex(/^https?:\/\/[^/\s]+\/[A-Za-z0-9-]+_[A-Za-z0-9]+$/, {
        error: 'COGNITO_ISSUER must look like <http(s)://host>/<user pool id>',
      }),
    ),
    /** App client the web app signs in with; access tokens for other clients are rejected. */
    COGNITO_CLIENT_ID: z
      .string({ error: 'COGNITO_CLIENT_ID is required' })
      .check(z.regex(/^[A-Za-z0-9]{1,128}$/, { error: 'COGNITO_CLIENT_ID must be alphanumeric' })),
    LOG_LEVEL: z._default(z.enum(LOG_LEVELS), 'info'),
    /** Emits Prisma query timings at debug level when true. */
    PRISMA_LOG_QUERIES: z._default(booleanFromString, false),
  });

export type ServiceConfig = z.infer<ReturnType<typeof serviceEnvSchema>>;

/** DI token of the service's ServiceConfig. */
export const APP_CONFIG = Symbol('APP_CONFIG');

class InvalidConfigError extends Error {
  constructor(issues: string[]) {
    super(`Invalid configuration: ${issues.join('; ')}`);
    this.name = 'InvalidConfigError';
  }
}

/** Parses and validates process environment once at startup; fails fast on bad config. */
export function loadServiceConfig(env: NodeJS.ProcessEnv, defaultPort: number): ServiceConfig {
  const result = serviceEnvSchema(defaultPort).safeParse(env);
  if (!result.success) {
    // Report variable names and reasons only: never echo values, they may be secrets.
    throw new InvalidConfigError(
      result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  return result.data;
}
