import type { Request, Response } from 'express';

import { getRequestContext, runWithRequestContext } from '../context/request-context.js';
import { REQUEST_ID_HEADER, requestContextMiddleware } from './request-context.middleware.js';

function fakeResponse() {
  const headers = new Map<string, string>();
  const response = {
    setHeader: (name: string, value: string) => headers.set(name, value),
  } as unknown as Response;
  return { response, headers };
}

const request = { headers: { [REQUEST_ID_HEADER]: 'client-chosen' } } as unknown as Request;

describe('requestContextMiddleware', () => {
  it('opens a context with a new id and returns it in x-request-id', () => {
    const { response, headers } = fakeResponse();
    let seen: string | undefined;

    requestContextMiddleware(() => 'generated-id')(request, response, () => {
      seen = getRequestContext()?.requestId;
    });

    expect(seen).toBe('generated-id');
    expect(headers.get(REQUEST_ID_HEADER)).toBe('generated-id');
  });

  it('reuses the context the Lambda handler opened and ignores the client header', () => {
    const { response, headers } = fakeResponse();
    let seen: string | undefined;

    runWithRequestContext({ requestId: 'aws-request-id' }, () => {
      requestContextMiddleware(() => 'unused')(request, response, () => {
        seen = getRequestContext()?.requestId;
      });
    });

    expect(seen).toBe('aws-request-id');
    expect(headers.get(REQUEST_ID_HEADER)).toBe('aws-request-id');
  });

  it('generates UUIDs by default', () => {
    const { response, headers } = fakeResponse();
    requestContextMiddleware()(request, response, () => undefined);
    expect(headers.get(REQUEST_ID_HEADER)).toMatch(/^[0-9a-f-]{36}$/);
  });
});
