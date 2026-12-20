import { jest } from '@jest/globals';
import type { Request, Response } from 'express';

import { getRequestContext, runWithRequestContext } from '../context/index.js';
import { requestContextMiddleware } from './request-context.middleware.js';

function fakeResponse() {
  const headers = new Map<string, string>();
  const response = {
    setHeader: (name: string, value: string) => headers.set(name, value),
  } as unknown as Response;
  return { response, headers };
}

const request = { headers: { 'x-request-id': 'client-chosen' } } as unknown as Request;

describe('requestContextMiddleware', () => {
  it('opens a context with a new UUID and returns it in x-request-id', () => {
    jest.spyOn(crypto, 'randomUUID').mockReturnValue('0b6a3c1e-9d4f-4c2a-8e7b-1f2d3c4b5a69');
    const { response, headers } = fakeResponse();
    let seen: string | undefined;

    requestContextMiddleware()(request, response, () => {
      seen = getRequestContext()?.requestId;
    });

    expect(seen).toBe('0b6a3c1e-9d4f-4c2a-8e7b-1f2d3c4b5a69');
    expect(headers.get('x-request-id')).toBe(seen);
  });

  it('reuses the context the Lambda handler opened and ignores the client header', () => {
    const { response, headers } = fakeResponse();
    let seen: string | undefined;

    runWithRequestContext({ requestId: 'aws-request-id' }, () => {
      requestContextMiddleware()(request, response, () => {
        seen = getRequestContext()?.requestId;
      });
    });

    expect(seen).toBe('aws-request-id');
    expect(headers.get('x-request-id')).toBe('aws-request-id');
  });

  it('gives every request its own id', () => {
    const first = fakeResponse();
    const second = fakeResponse();
    requestContextMiddleware()(request, first.response, () => undefined);
    requestContextMiddleware()(request, second.response, () => undefined);

    expect(first.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.headers.get('x-request-id')).not.toBe(second.headers.get('x-request-id'));
  });
});
