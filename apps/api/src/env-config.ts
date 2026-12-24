import type { ServiceConfig } from '@task-platform/nest-common';
import { loadServiceConfig } from '@task-platform/nest-common';

/** The tasks API's configuration from the environment; it listens on port 3000 by default. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServiceConfig {
  return loadServiceConfig(env, 3000);
}
