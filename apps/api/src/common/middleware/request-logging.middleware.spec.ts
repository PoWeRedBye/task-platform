import { jest } from '@jest/globals';
import type { NextFunction, Request, Response } from 'express';
import { EventEmitter } from 'node:events';

import { captureLogs } from '../../../test/support/fakes.js';
import { runWithRequestContext } from '../context/index.js';
import { JsonLogger } from '../logging/index.js';
import { RequestLoggingMiddleware } from './request-logging.middleware.js';

function fakeResponse(statusCode: number, writableFinished = true): Response {
  return Object.assign(new EventEmitter(), { statusCode, writableFinished }) as unknown as Response;
}

describe('RequestLoggingMiddleware', () => {
  it('logs method, path without query string, status and duration once the response closes', () => {
    const logs = captureLogs();
    jest
      .spyOn(process.hrtime, 'bigint')
      .mockReturnValueOnce(1_000_000n)
      .mockReturnValueOnce(13_456_789n);
    const middleware = new RequestLoggingMiddleware(new JsonLogger('info'));
    const request = { method: 'POST', originalUrl: '/tasks?token=secret' } as Request;
    const response = fakeResponse(201);
    const next: NextFunction = jest.fn();

    middleware.use(request, response, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(logs.lines).toHaveLength(0);

    response.emit('close');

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

  it('logs requests the client aborted before the response was sent', () => {
    const logs = captureLogs();
    const middleware = new RequestLoggingMiddleware(new JsonLogger('info'));
    const response = fakeResponse(200, false);

    middleware.use({ method: 'GET', originalUrl: '/tasks' } as Request, response, jest.fn());
    response.emit('close');

    expect(logs.lines[0]).toMatchObject({ message: 'request aborted', path: '/tasks' });
  });

  it('logs once when the response emits both finish and close', () => {
    const logs = captureLogs();
    const middleware = new RequestLoggingMiddleware(new JsonLogger('info'));
    const response = fakeResponse(204);

    middleware.use({ method: 'DELETE', originalUrl: '/tasks/1' } as Request, response, jest.fn());
    response.emit('finish');
    response.emit('close');

    expect(logs.lines).toEqual([
      expect.objectContaining({ message: 'request completed', statusCode: 204 }),
    ]);
  });

  it('logs on finish alone (the Lambda adapter never emits close)', () => {
    const logs = captureLogs();
    const middleware = new RequestLoggingMiddleware(new JsonLogger('info'));
    const response = fakeResponse(200);

    middleware.use({ method: 'GET', originalUrl: '/health' } as Request, response, jest.fn());
    response.emit('finish');

    expect(logs.lines).toEqual([expect.objectContaining({ message: 'request completed' })]);
  });

  it('logs the request id and the user id set later by the guard', () => {
    const logs = captureLogs();
    const middleware = new RequestLoggingMiddleware(new JsonLogger('info'));
    const response = fakeResponse(200);
    const context: { requestId: string; userId?: string } = { requestId: 'req-9' };

    runWithRequestContext(context, () => {
      middleware.use({ method: 'GET', originalUrl: '/tasks' } as Request, response, jest.fn());
    });
    context.userId = 'user-1';
    // 'close' is emitted outside the async context, as it is by the socket.
    response.emit('close');

    expect(logs.lines[0]).toMatchObject({ type: 'request', requestId: 'req-9', userId: 'user-1' });
  });

  it('writes nothing when the log level is above info', () => {
    const logs = captureLogs();
    const middleware = new RequestLoggingMiddleware(new JsonLogger('warn'));
    const response = fakeResponse(200);

    middleware.use({ method: 'GET', originalUrl: '/health' } as Request, response, jest.fn());
    response.emit('close');

    expect(logs.lines).toEqual([]);
  });
});
