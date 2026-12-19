import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

import { AppModule } from './app.module.js';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { JsonLogger } from './common/json-logger.js';
import { RequestLoggingMiddleware } from './common/request-logging.middleware.js';
import { type AppConfig, loadConfig } from './config/app-config.js';

export const REQUEST_BODY_LIMIT = '10kb';

export interface CreatedApp {
  app: NestExpressApplication;
  config: AppConfig;
  logger: JsonLogger;
}

/** Applies HTTP behaviour shared by the local server, the Lambda handler and tests. */
export function configureApp(app: NestExpressApplication, logger: JsonLogger): void {
  app.disable('x-powered-by');
  const requestLogging = new RequestLoggingMiddleware(logger);
  app.use((req: Request, res: Response, next: NextFunction) => {
    requestLogging.use(req, res, next);
  });
  app.useBodyParser('json', { limit: REQUEST_BODY_LIMIT });
  app.useGlobalFilters(new AllExceptionsFilter(logger));
  app.enableShutdownHooks();
}

/** Builds the Nest application. Shared by the local entrypoint (main.ts) and Lambda (lambda.ts). */
export async function createApp(env: NodeJS.ProcessEnv = process.env): Promise<CreatedApp> {
  const config = loadConfig(env);
  const logger = new JsonLogger(config.LOG_LEVEL);
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule.forRoot(config, logger),
    // Nest 12 types its options as a class but documents plain object literals as the usage.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    { logger, bodyParser: false, abortOnError: false },
  );
  configureApp(app, logger);
  return { app, config, logger };
}
