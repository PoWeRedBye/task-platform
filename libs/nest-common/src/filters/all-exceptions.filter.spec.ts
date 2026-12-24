import { jest } from '@jest/globals';
import type { ArgumentsHost } from '@nestjs/common';
import { BadRequestException, HttpException, NotFoundException } from '@nestjs/common';

import {
  ConflictError,
  DatabaseUnavailableError,
  ForbiddenError,
  InvalidAccessTokenError,
  NotFoundError,
} from '../errors/index.js';
import { JsonLogger } from '../logging/index.js';
import { captureLogs } from '../testing/index.js';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

function createHost() {
  const json = jest.fn();
  const status = jest.fn(() => ({ json }));
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ method: 'POST', path: '/tasks' }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('AllExceptionsFilter', () => {
  function setup() {
    const logs = captureLogs();
    const filter = new AllExceptionsFilter(new JsonLogger('debug'));
    return { filter, logs };
  }

  it('passes through bodies that already follow the API error contract', () => {
    const { filter, logs } = setup();
    const { host, status, json } = createHost();
    const body = {
      statusCode: 400,
      error: 'Bad Request',
      message: 'Validation failed',
      issues: [],
    };

    filter.catch(new BadRequestException(body), host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(body);
    expect(logs.lines).toHaveLength(0);
  });

  it('normalises framework HttpExceptions', () => {
    const { filter } = setup();
    const { host, json } = createHost();
    filter.catch(new NotFoundException(), host);
    expect(json).toHaveBeenCalledWith({
      statusCode: 404,
      error: 'Not Found',
      message: 'Not Found',
    });
  });

  it('uses string payloads of HttpExceptions as the message', () => {
    const { filter } = setup();
    const { host, json } = createHost();
    filter.catch(new HttpException('Too many', 429), host);
    expect(json).toHaveBeenCalledWith({
      statusCode: 429,
      error: 'Too Many Requests',
      message: 'Too many',
    });
  });

  it('hides messages of 5xx HttpExceptions', () => {
    const { filter } = setup();
    const { host, json } = createHost();
    filter.catch(new HttpException({ secret: 'internal detail' }, 502), host);
    expect(json).toHaveBeenCalledWith({
      statusCode: 502,
      error: 'Bad Gateway',
      message: 'Internal server error',
    });
  });

  it('hides details of a 5xx HttpException even when its body follows the contract', () => {
    const { filter } = setup();
    const { host, status, json } = createHost();
    const body = {
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Postgres auth failed',
    };

    filter.catch(new HttpException(body, 500), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Internal server error',
    });
  });

  it('takes the status from the exception, not from its body', () => {
    const { filter } = setup();
    const { host, status, json } = createHost();

    filter.catch(
      new HttpException({ statusCode: 200, error: 'Conflict', message: 'Already exists' }, 409),
      host,
    );

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 409 }));
  });

  it('maps DatabaseUnavailableError to 503 and logs the cause server-side only', () => {
    const { filter, logs } = setup();
    const { host, status, json } = createHost();

    filter.catch(
      new DatabaseUnavailableError({ cause: new Error('Server selection timeout') }),
      host,
    );

    expect(status).toHaveBeenCalledWith(503);
    expect(json).toHaveBeenCalledWith({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Service temporarily unavailable',
    });
    expect(logs.lines[0]).toMatchObject({
      level: 'error',
      method: 'POST',
      path: '/tasks',
      statusCode: 503,
      cause: 'Server selection timeout',
    });
  });

  it.each([
    [new NotFoundError('Group not found'), 404, 'Not Found'],
    [new ForbiddenError('Only the group admin can do this'), 403, 'Forbidden'],
    [new ConflictError('You are already in a group'), 409, 'Conflict'],
  ])('maps domain error %p to its status with its message', (error, statusCode, name) => {
    const { filter, logs } = setup();
    const { host, status, json } = createHost();

    filter.catch(error, host);

    expect(status).toHaveBeenCalledWith(statusCode);
    expect(json).toHaveBeenCalledWith({ statusCode, error: name, message: error.message });
    expect(logs.lines).toEqual([]);
  });

  it('maps a token the user pool rejects after the guard to 401', () => {
    const { filter } = setup();
    const { host, status, json } = createHost();

    filter.catch(new InvalidAccessTokenError(), host);

    expect(status).toHaveBeenCalledWith(401);
    expect(json).toHaveBeenCalledWith({
      statusCode: 401,
      error: 'Unauthorized',
      message: 'Invalid or expired access token',
    });
  });

  it('returns a generic 500 for unexpected errors without leaking details', () => {
    const { filter, logs } = setup();
    const { host, json } = createHost();

    filter.catch(new Error('connection string postgresql://user:pw@host is wrong'), host);

    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Internal server error',
    });
    expect(logs.lines[0]).toMatchObject({ level: 'error', statusCode: 500 });
  });

  it('handles non-Error throwables', () => {
    const { filter, logs } = setup();
    const { host, status } = createHost();
    filter.catch('string thrown', host);
    expect(status).toHaveBeenCalledWith(500);
    expect(logs.lines[0]).toMatchObject({ message: 'string thrown' });
  });
});
