import type { ExecutionContext } from '@nestjs/common';
import { createParamDecorator } from '@nestjs/common';

import type { AuthenticatedRequest } from '@task-platform/nest-common';

import type { Caller } from '../../interfaces/index.js';

/** Resolves the caller and their token, both set by AuthGuard. Only valid on routes that are not @Public(). */
function currentCallerFactory(_data: unknown, context: ExecutionContext): Caller {
  const { user, accessToken } = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!user || !accessToken) {
    throw new Error('CurrentCaller used on a route that AuthGuard did not authenticate');
  }
  return { id: user.id, accessToken };
}

export const CurrentCaller = createParamDecorator(currentCallerFactory);
