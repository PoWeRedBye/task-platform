import { jest } from '@jest/globals';
import type { NextFunction, Request, Response } from 'express';
import { EventEmitter } from 'node:events';

import { captureLogs } from '../../../test/support/fakes.js';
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
});
