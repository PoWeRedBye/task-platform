import { jest } from '@jest/globals';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import type { AccessTokenVerifier } from '../../services/access-token-verifier.js';
import { type RequestContext, runWithRequestContext } from '../context/request-context.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { IdentityProviderUnavailableError } from '../errors/identity-provider-unavailable.error.js';
import { InvalidAccessTokenError } from '../errors/invalid-access-token.error.js';
import { AuthGuard, type AuthenticatedRequest } from './auth.guard.js';

function setup(options: { isPublic?: boolean; authorization?: string } = {}) {
  const reflector = new Reflector();
  jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(options.isPublic);
  const verify = jest.fn<AccessTokenVerifier['verify']>();
  const request = { headers: { authorization: options.authorization } } as AuthenticatedRequest;
  const context = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  const guard = new AuthGuard(reflector, { verify });
  return { guard, verify, request, context, reflector };
}

describe('AuthGuard', () => {
  it('lets @Public() routes through without a token', async () => {
    const { guard, verify, context, reflector } = setup({ isPublic: true });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(verify).not.toHaveBeenCalled();
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(IS_PUBLIC_KEY, [undefined, undefined]);
  });

  it('attaches the verified user to the request', async () => {
    const { guard, verify, request, context } = setup({ authorization: 'Bearer abc.def.ghi' });
    verify.mockResolvedValue({ id: 'user-1' });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(verify).toHaveBeenCalledWith('abc.def.ghi');
    expect(request.user).toEqual({ id: 'user-1' });
  });

  it('accepts the scheme case-insensitively', async () => {
    const { guard, verify, context } = setup({ authorization: 'bearer abc.def.ghi' });
    verify.mockResolvedValue({ id: 'user-1' });
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it.each([undefined, '', 'Basic abc', 'Bearer', 'Bearer a b'])(
    'rejects authorization header %j with 401',
    async (authorization) => {
      const { guard, verify, context } = setup({ authorization });
      await expect(guard.canActivate(context)).rejects.toMatchObject({
        response: { statusCode: 401, error: 'Unauthorized', message: 'Authentication required' },
      });
      expect(verify).not.toHaveBeenCalled();
    },
  );

  it('rejects an invalid token with 401', async () => {
    const { guard, verify, context } = setup({ authorization: 'Bearer forged' });
    verify.mockRejectedValue(new InvalidAccessTokenError());
    await expect(guard.canActivate(context)).rejects.toMatchObject({
      response: { statusCode: 401, message: 'Invalid or expired access token' },
    });
  });

  it('propagates identity provider outages (mapped to 503 by the filter)', async () => {
    const { guard, verify, context } = setup({ authorization: 'Bearer token' });
    const outage = new IdentityProviderUnavailableError();
    verify.mockRejectedValue(outage);
    await expect(guard.canActivate(context)).rejects.toBe(outage);
  });

  it('records the user id in the request context for log lines', async () => {
    const { guard, verify, context } = setup({ authorization: 'Bearer abc.def.ghi' });
    verify.mockResolvedValue({ id: 'user-1' });
    const requestContext: RequestContext = { requestId: 'r1' };

    await runWithRequestContext(requestContext, () => guard.canActivate(context));

    expect(requestContext.userId).toBe('user-1');
  });
});
