import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

import { getRequestContext } from '../context/request-context.js';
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
    // 'finish' fires from the socket, outside the request's async context: keep a reference
    // (the guard fills in userId later on this same object).
    const context = getRequestContext();
    response.once('finish', () => {
      const durationMs = Number(this.now() - startedAt) / 1e6;
      this.logger.info('request completed', {
        type: 'request',
        requestId: context?.requestId,
        userId: context?.userId,
        method: request.method,
        path: request.originalUrl.split('?')[0],
        statusCode: response.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
      });
    });
    next();
  }
}
