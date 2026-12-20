import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

import { getRequestContext, runWithRequestContext } from '../context/request-context.js';

export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Opens the request context (unless the Lambda handler already did, with the invocation id)
 * and returns its id in `x-request-id`, so a failing request seen in the browser can be found
 * in the logs. Incoming x-request-id headers are ignored: ids are never client-controlled.
 */
export function requestContextMiddleware(createId: () => string = randomUUID) {
  return (_request: Request, response: Response, next: NextFunction): void => {
    const existing = getRequestContext();
    const context = existing ?? { requestId: createId() };
    response.setHeader(REQUEST_ID_HEADER, context.requestId);
    if (existing) {
      next();
      return;
    }
    runWithRequestContext(context, next);
  };
}
