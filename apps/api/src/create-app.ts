import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import type { ServiceConfig } from '@task-platform/nest-common';
import { JsonLogger, configureApp } from '@task-platform/nest-common';

import { AppModule } from './app.module.js';
import { loadConfig } from './env-config.js';

interface CreatedApp {
  app: NestExpressApplication;
  config: ServiceConfig;
  logger: JsonLogger;
}

/** Builds the Nest application (used by main.ts). */
export async function createApp(env: NodeJS.ProcessEnv = process.env): Promise<CreatedApp> {
  const config = loadConfig(env);
  const logger = new JsonLogger(config.LOG_LEVEL);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config, logger), {
    logger,
    bodyParser: false,
    abortOnError: false,
  });
  configureApp(app, logger);
  return { app, config, logger };
}
