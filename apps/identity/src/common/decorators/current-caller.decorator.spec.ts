import type { ExecutionContext } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants.js';

import { CurrentCaller } from './current-caller.decorator.js';

type ParamFactory = (data: unknown, context: ExecutionContext) => unknown;

/** The function Nest runs to resolve a @CurrentCaller() parameter. */
function resolver(): ParamFactory {
  class Controller {
    handle(@CurrentCaller() _user: unknown): void {
      // route handler stub
    }
  }
  const args = Reflect.getMetadata(ROUTE_ARGS_METADATA, Controller, 'handle') as Record<
    string,
    { factory: ParamFactory }
  >;
  const [entry] = Object.values(args);
  if (!entry) throw new Error('@CurrentCaller() registered no parameter');
  return entry.factory;
}

function contextWith(request: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('@CurrentCaller()', () => {
  it('resolves to the user and token set by AuthGuard', () => {
    expect(
      resolver()(undefined, contextWith({ user: { id: 'u1' }, accessToken: 'a.b.c' })),
    ).toEqual({ id: 'u1', accessToken: 'a.b.c' });
  });

  it.each([{}, { user: { id: 'u1' } }, { accessToken: 'a.b.c' }])(
    'fails loudly on a route the guard did not authenticate (%j)',
    (request) => {
      expect(() => resolver()(undefined, contextWith(request))).toThrow(/AuthGuard/);
    },
  );
});
