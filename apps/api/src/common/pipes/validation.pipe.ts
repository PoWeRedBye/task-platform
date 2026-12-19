import {
  type ArgumentMetadata,
  BadRequestException,
  type ValidationError,
  ValidationPipe,
} from '@nestjs/common';

import type {
  ApiErrorResponseDto,
  ValidationIssueDto,
} from '../../dto/response/api-error.response.dto.js';

/** Flattens class-validator errors (including nested objects) into `{ path, message }` issues. */
export function toValidationIssues(errors: ValidationError[], parent = ''): ValidationIssueDto[] {
  return errors.flatMap((error) => {
    const path = parent ? `${parent}.${error.property}` : error.property;
    const own = Object.values(error.constraints ?? {}).map((message) => ({ path, message }));
    return [...own, ...toValidationIssues(error.children ?? [], path)];
  });
}

function validationFailed(issues: ValidationIssueDto[]): BadRequestException {
  const body: ApiErrorResponseDto = {
    statusCode: 400,
    error: 'Bad Request',
    message: 'Validation failed',
    issues,
  };
  return new BadRequestException(body);
}

/**
 * Global validation for DTO classes (class-validator + class-transformer).
 * - Unknown properties are stripped, not rejected.
 * - Request bodies must be JSON objects: arrays and primitives would otherwise skip DTO validation.
 * - Errors use the ApiErrorResponse shape with one issue per failed constraint.
 */
export class AppValidationPipe extends ValidationPipe {
  constructor() {
    super({
      whitelist: true,
      transform: true,
      // One issue per field, like the previous zod contract: the first failed rule.
      stopAtFirstError: true,
      exceptionFactory: (errors) => validationFailed(toValidationIssues(errors)),
    });
  }

  override async transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    if (
      metadata.type === 'body' &&
      (typeof value !== 'object' || value === null || Array.isArray(value))
    ) {
      throw validationFailed([{ path: '', message: 'Request body must be a JSON object' }]);
    }
    return super.transform(value, metadata) as Promise<unknown>;
  }
}
