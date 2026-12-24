/**
 * A business rule said no. Services throw the subclasses below instead of HTTP exceptions;
 * AllExceptionsFilter turns them into the status code and keeps the message, so messages must be
 * written for users and never contain internal details.
 */
export abstract class DomainError extends Error {
  abstract readonly statusCode: 403 | 404 | 409;
}

/** The resource does not exist for the caller (also used when it exists but is not theirs). */
export class NotFoundError extends DomainError {
  readonly statusCode = 404;
  override readonly name = 'NotFoundError';
}

/** The caller may see the resource but not do this to it. */
export class ForbiddenError extends DomainError {
  readonly statusCode = 403;
  override readonly name = 'ForbiddenError';
}

/** The request clashes with the current state (e.g. already a member). */
export class ConflictError extends DomainError {
  readonly statusCode = 409;
  override readonly name = 'ConflictError';
}
