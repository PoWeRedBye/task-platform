import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Per-request values available anywhere in the call chain without passing them around
 * (the backend counterpart of a React context). AsyncLocalStorage follows the request across
 * awaits, timers and callbacks, so the logger can stamp every line with the request id.
 */
export interface RequestContext {
  /** In Lambda the invocation's awsRequestId, so our logs line up with Lambda's own lines. */
  readonly requestId: string;
  /** Cognito `sub` of the caller, set by AuthGuard once the token is verified. */
  userId?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithRequestContext<T>(context: RequestContext, callback: () => T): T {
  return storage.run(context, callback);
}

/** The current request's context, or undefined outside a request (bootstrap, tests). */
export function getRequestContext(): RequestContext | undefined {
  return storage.getStore();
}
