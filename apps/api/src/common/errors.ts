/** Raised by the data-access layer when the database cannot be reached. Mapped to HTTP 503. */
export class DatabaseUnavailableError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('Database is unavailable', options);
    this.name = 'DatabaseUnavailableError';
  }
}
