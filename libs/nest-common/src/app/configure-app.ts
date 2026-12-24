import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

import { AllExceptionsFilter } from '../filters/index.js';
import type { JsonLogger } from '../logging/index.js';
import { RequestLoggingMiddleware, requestContextMiddleware } from '../middleware/index.js';
import { AppValidationPipe } from '../pipes/index.js';

const REQUEST_BODY_LIMIT = '10kb';

/**
 * HTTP behaviour every service shares: request context and id, one log line per request, JSON
 * body limit, DTO validation and the common error shape. Used by each service's createApp and
 * by the HTTP tests, so both run the same stack.
 */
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
