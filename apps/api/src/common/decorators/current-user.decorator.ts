import type { ExecutionContext } from '@nestjs/common';
import { createParamDecorator } from '@nestjs/common';

import type { AuthenticatedUser } from '../../interfaces/index.js';
import type { AuthenticatedRequest } from '../guards/index.js';

/** Resolves the caller set by AuthGuard. Only valid on routes that are not @Public(). */
function currentUserFactory(_data: unknown, context: ExecutionContext): AuthenticatedUser {
  const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
  if (!user) throw new Error('CurrentUser used on a route that AuthGuard did not authenticate');
  return user;
}

export const CurrentUser = createParamDecorator(currentUserFactory);
