import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { getRequestContext } from '../context/index.js';
import { IS_PUBLIC_KEY } from '../decorators/index.js';
import type { ApiErrorResponseDto } from '../dto/response/index.js';
import { InvalidAccessTokenError } from '../errors/index.js';
import type { AuthenticatedUser } from '../interfaces/index.js';
import { AccessTokenVerifier } from '../services/index.js';

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  /** The verified bearer token, for calls a service makes to the user pool on the caller's behalf. */
  accessToken?: string;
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
      request.accessToken = token;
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
