import { jest } from '@jest/globals';
import type { NextFunction, Request, Response } from 'express';
import { EventEmitter } from 'node:events';

import { captureLogs } from '../../../test/support/fakes.js';
import { runWithRequestContext } from '../context/request-context.js';
import { JsonLogger } from '../logging/json-logger.js';
import { RequestLoggingMiddleware } from './request-logging.middleware.js';

describe('RequestLoggingMiddleware', () => {
  it('logs method, path without query string, status and duration once the response finishes', () => {
    const logs = captureLogs();
    const clock = [1_000_000n, 13_456_789n];
    const middleware = new RequestLoggingMiddleware(
      new JsonLogger('info', logs.write),
      () => clock.shift() ?? 0n,
    );
    const request = { method: 'POST', originalUrl: '/tasks?token=secret' } as Request;
    const response = Object.assign(new EventEmitter(), { statusCode: 201 }) as unknown as Response;
    const next: NextFunction = jest.fn();

    middleware.use(request, response, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(logs.lines).toHaveLength(0);

    response.emit('finish');

    expect(logs.lines).toEqual([
      expect.objectContaining({
        level: 'info',
        message: 'request completed',
        type: 'request',
        method: 'POST',
        path: '/tasks',
        statusCode: 201,
        durationMs: 12.46,
        timestamp: expect.any(String) as unknown,
      }),
    ]);
    expect(JSON.stringify(logs.lines)).not.toContain('secret');
  });

  it('uses the high-resolution clock by default', () => {
    const logs = captureLogs();
    const middleware = new RequestLoggingMiddleware(new JsonLogger('info', logs.write));
    const response = Object.assign(new EventEmitter(), { statusCode: 200 }) as unknown as Response;
    middleware.use({ method: 'GET', originalUrl: '/health' } as Request, response, jest.fn());
    response.emit('finish');
    expect(logs.lines[0]?.durationMs).toEqual(expect.any(Number));
  });

  it('logs the request id and the user id set later by the guard', () => {
    const logs = captureLogs();
    const middleware = new RequestLoggingMiddleware(new JsonLogger('info', logs.write));
    const request = { method: 'GET', originalUrl: '/tasks' } as Request;
    const response = Object.assign(new EventEmitter(), { statusCode: 200 }) as unknown as Response;
    const context: { requestId: string; userId?: string } = { requestId: 'req-9' };

    runWithRequestContext(context, () => {
      middleware.use(request, response, jest.fn());
    });
    context.userId = 'user-1';
    // 'finish' is emitted outside the async context, as it is by the socket.
    response.emit('finish');

    expect(logs.lines[0]).toMatchObject({ type: 'request', requestId: 'req-9', userId: 'user-1' });
  });
});
