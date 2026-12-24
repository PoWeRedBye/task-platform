import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch, HttpException, HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';
import { STATUS_CODES } from 'node:http';

import type { ApiErrorResponseDto } from '../dto/response/index.js';
import {
  DatabaseUnavailableError,
  DomainError,
  IdentityProviderUnavailableError,
  InvalidAccessTokenError,
} from '../errors/index.js';
import type { JsonLogger } from '../logging/index.js';

/**
 * Converts every error into the ApiErrorResponseDto shape.
 * Unexpected errors are logged with their stack server-side and returned to
 * clients as a generic 500 so implementation details never leak.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: JsonLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();
    const body = this.toResponse(exception);

    if (body.statusCode >= 500) {
      this.logger.error(exception instanceof Error ? exception : String(exception), {
        method: request.method,
        path: request.path,
        statusCode: body.statusCode,
        ...(exception instanceof Error && exception.cause instanceof Error
          ? { cause: exception.cause.message }
          : {}),
      });
    }

    response.status(body.statusCode).json(body);
  }

  private toResponse(exception: unknown): ApiErrorResponseDto {
    if (
      exception instanceof DatabaseUnavailableError ||
      exception instanceof IdentityProviderUnavailableError
    ) {
      return errorBody(HttpStatus.SERVICE_UNAVAILABLE, 'Service temporarily unavailable');
    }

    if (exception instanceof DomainError) return errorBody(exception.statusCode, exception.message);

    // The guard already answers 401 for bad tokens; this covers a token the user pool rejects
    // later, e.g. one revoked by signing out.
    if (exception instanceof InvalidAccessTokenError) {
      return errorBody(HttpStatus.UNAUTHORIZED, 'Invalid or expired access token');
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      // 5xx never carries details to the client, whatever the exception says.
      if (status >= 500) return errorBody(status, 'Internal server error');
      const payload = exception.getResponse();
      if (isApiErrorResponseDto(payload)) {
        const { error, message, issues } = payload;
        return issues
          ? { statusCode: status, error, message, issues }
          : { statusCode: status, error, message };
      }
      // Errors raised by express middleware (e.g. malformed JSON, body too large)
      // arrive as HttpExceptions with framework-specific bodies; normalise them.
      return errorBody(status, typeof payload === 'string' ? payload : exception.message);
    }

    return errorBody(HttpStatus.INTERNAL_SERVER_ERROR, 'Internal server error');
  }
}

function errorBody(statusCode: number, message: string): ApiErrorResponseDto {
  return { statusCode, error: STATUS_CODES[statusCode] ?? 'Error', message };
}

function isApiErrorResponseDto(value: unknown): value is ApiErrorResponseDto {
  return (
    typeof value === 'object' &&
    value !== null &&
    'statusCode' in value &&
    'error' in value &&
    'message' in value &&
    typeof value.message === 'string'
  );
}
