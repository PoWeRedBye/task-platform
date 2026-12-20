import { type ExecutionContext, createParamDecorator } from '@nestjs/common';

import type { AuthenticatedUser } from '../../interfaces/authenticated-user.interface.js';
import type { AuthenticatedRequest } from '../guards/auth.guard.js';

/** Resolves the caller set by AuthGuard. Only valid on routes that are not @Public(). */
export function currentUserFactory(_data: unknown, context: ExecutionContext): AuthenticatedUser {
  const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
  if (!user) throw new Error('CurrentUser used on a route that AuthGuard did not authenticate');
  return user;
}

export const CurrentUser = createParamDecorator(currentUserFactory);
