import type { NextFunction, Request, Response } from 'express';

import { runWithRequestContext } from '../context/index.js';

const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Opens the request context with a new id and returns it in `x-request-id`, so a failing request
 * seen in the browser can be found in the logs. Incoming x-request-id headers are ignored: ids
 * are never client-controlled.
 */
export function requestContextMiddleware() {
  return (_request: Request, response: Response, next: NextFunction): void => {
    const context = { requestId: crypto.randomUUID() };
    response.setHeader(REQUEST_ID_HEADER, context.requestId);
    runWithRequestContext(context, next);
  };
}
