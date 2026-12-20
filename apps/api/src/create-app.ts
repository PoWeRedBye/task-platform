import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

import { AppModule } from './app.module.js';
import { AllExceptionsFilter } from './common/filters/index.js';
import { JsonLogger } from './common/logging/index.js';
import { RequestLoggingMiddleware, requestContextMiddleware } from './common/middleware/index.js';
import { AppValidationPipe } from './common/pipes/index.js';
import type { AppConfig } from './env-config.js';
import { loadConfig } from './env-config.js';

const REQUEST_BODY_LIMIT = '10kb';

interface CreatedApp {
  app: NestExpressApplication;
  config: AppConfig;
  logger: JsonLogger;
}

/** Applies HTTP behaviour shared by the local server, the Lambda handler and tests. */
export function configureApp(app: NestExpressApplication, logger: JsonLogger): void {
  app.disable('x-powered-by');
  // First: everything after it (logging, guard, handlers, filters) runs inside the context.
  app.use(requestContextMiddleware());
  const requestLogging = new RequestLoggingMiddleware(logger);
  app.use((req: Request, res: Response, next: NextFunction) => {
    requestLogging.use(req, res, next);
  });
  app.useBodyParser('json', { limit: REQUEST_BODY_LIMIT });
  app.useGlobalPipes(new AppValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter(logger));
  app.enableShutdownHooks();
}

/** Builds the Nest application. Shared by the local entrypoint (main.ts) and Lambda (lambda.ts). */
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
