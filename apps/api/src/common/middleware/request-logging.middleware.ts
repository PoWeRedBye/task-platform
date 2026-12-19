import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

import type { JsonLogger } from '../logging/json-logger.js';

/**
 * Logs one structured line per completed request (including 404s and errors
 * raised before routing, which interceptors would miss). Only method, path,
 * status and duration are logged: no bodies, headers or query strings, which
 * may carry tokens or personal data.
 */
export class RequestLoggingMiddleware implements NestMiddleware {
  constructor(
    private readonly logger: JsonLogger,
    private readonly now: () => bigint = () => process.hrtime.bigint(),
  ) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const startedAt = this.now();
    response.once('finish', () => {
      const durationMs = Number(this.now() - startedAt) / 1e6;
      this.logger.info('request completed', {
        type: 'request',
        method: request.method,
        path: request.originalUrl.split('?')[0],
        statusCode: response.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
      });
    });
    next();
  }
}
