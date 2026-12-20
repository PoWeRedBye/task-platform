import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

import { getRequestContext } from '../context/index.js';
import type { JsonLogger } from '../logging/index.js';

/**
 * Logs one structured line per request (including 404s, errors raised before routing, which
 * interceptors would miss, and requests the client aborted). Only method, path, status and
 * duration are logged: no bodies, headers or query strings, which may carry tokens or
 * personal data.
 */
export class RequestLoggingMiddleware implements NestMiddleware {
  constructor(private readonly logger: JsonLogger) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const startedAt = process.hrtime.bigint();
    // The events fire from the socket, outside the request's async context: keep a reference
    // (the guard fills in userId later on this same object).
    const context = getRequestContext();
    let logged = false;
    const log = (message: string) => {
      if (logged) return;
      logged = true;
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
      this.logger.info(message, {
        type: 'request',
        requestId: context?.requestId,
        userId: context?.userId,
        method: request.method,
        path: request.originalUrl.split('?')[0],
        statusCode: response.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
      });
    };
    // 'finish': the response was sent. 'close' without 'finish': the client went away first.
    // Both are needed: the Lambda adapter (serverless-express) emits only 'finish'.
    response.once('finish', () => {
      log('request completed');
    });
    response.once('close', () => {
      log(response.writableFinished ? 'request completed' : 'request aborted');
    });
    next();
  }
}
