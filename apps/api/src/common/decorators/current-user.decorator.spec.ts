import type { ExecutionContext } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants.js';

import { CurrentUser } from './current-user.decorator.js';

type ParamFactory = (data: unknown, context: ExecutionContext) => unknown;

/** The function Nest runs to resolve a @CurrentUser() parameter. */
function resolver(): ParamFactory {
  class Controller {
    handle(@CurrentUser() _user: unknown): void {
      // route handler stub
    }
  }
  const args = Reflect.getMetadata(ROUTE_ARGS_METADATA, Controller, 'handle') as Record<
    string,
    { factory: ParamFactory }
  >;
  const [entry] = Object.values(args);
  if (!entry) throw new Error('@CurrentUser() registered no parameter');
  return entry.factory;
}

function contextWith(user: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('@CurrentUser()', () => {
  it('resolves to the user set by AuthGuard', () => {
    expect(resolver()(undefined, contextWith({ id: 'u1' }))).toEqual({ id: 'u1' });
  });

  it('fails loudly when used on a route the guard did not authenticate', () => {
    expect(() => resolver()(undefined, contextWith(undefined))).toThrow(/AuthGuard/);
  });
});
