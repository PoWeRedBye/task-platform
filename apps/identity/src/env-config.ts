import type { ServiceConfig } from '@task-platform/nest-common';
import { loadServiceConfig } from '@task-platform/nest-common';

/** The identity service's configuration from the environment; it listens on port 3002 by default. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServiceConfig {
  return loadServiceConfig(env, 3002);
}
