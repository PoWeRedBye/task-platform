import type { ExecutionContext } from '@nestjs/common';

import { currentUserFactory } from './current-user.decorator.js';

function contextWith(user: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('currentUserFactory', () => {
  it('returns the user set by AuthGuard', () => {
    expect(currentUserFactory(undefined, contextWith({ id: 'u1' }))).toEqual({ id: 'u1' });
  });

  it('fails loudly when used on a route the guard did not authenticate', () => {
    expect(() => currentUserFactory(undefined, contextWith(undefined))).toThrow(/AuthGuard/);
  });
});
