import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import type { ApiErrorResponseDto } from '../../dto/response/api-error.response.dto.js';
import type { AuthenticatedUser } from '../../interfaces/authenticated-user.interface.js';
import { AccessTokenVerifier } from '../../services/access-token-verifier.js';
import { getRequestContext } from '../context/request-context.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { InvalidAccessTokenError } from '../errors/invalid-access-token.error.js';

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

/** Bearer scheme, case-insensitive per RFC 7235; token characters per RFC 6750 (b64token). */
const BEARER = /^Bearer ([\w.~+/-]+=*)$/i;

/**
 * Global guard: every route needs a valid Cognito access token in `Authorization: Bearer …`
 * unless it is marked @Public(). Responds 401 with the standard error body otherwise.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly verifier: AccessTokenVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = BEARER.exec(request.headers.authorization ?? '')?.[1];
    if (!token) throw unauthorized('Authentication required');

    try {
      request.user = await this.verifier.verify(token);
    } catch (error) {
      if (error instanceof InvalidAccessTokenError) {
        throw unauthorized('Invalid or expired access token');
      }
      throw error;
    }
    const requestContext = getRequestContext();
    if (requestContext) requestContext.userId = request.user.id;
    return true;
  }
}

function unauthorized(message: string): UnauthorizedException {
  const body: ApiErrorResponseDto = {
    statusCode: HttpStatus.UNAUTHORIZED,
    error: 'Unauthorized',
    message,
  };
  return new UnauthorizedException(body);
}
