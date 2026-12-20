import type { NextFunction, Request, Response } from 'express';

import { getRequestContext, runWithRequestContext } from '../context/index.js';

const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Opens the request context (unless the Lambda handler already did, with the invocation id)
 * and returns its id in `x-request-id`, so a failing request seen in the browser can be found
 * in the logs. Incoming x-request-id headers are ignored: ids are never client-controlled.
 */
export function requestContextMiddleware() {
  return (_request: Request, response: Response, next: NextFunction): void => {
    const existing = getRequestContext();
    const context = existing ?? { requestId: crypto.randomUUID() };
    response.setHeader(REQUEST_ID_HEADER, context.requestId);
    if (existing) {
      next();
      return;
    }
    runWithRequestContext(context, next);
  };
}
