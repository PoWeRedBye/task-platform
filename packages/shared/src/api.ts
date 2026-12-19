export interface HealthResponse {
  status: 'ok';
  /** Process uptime in whole seconds. */
  uptime: number;
}

export interface ValidationIssue {
  path: string;
  message: string;
}

/** Error body returned by the API for every non-2xx response. */
export interface ApiErrorResponse {
  statusCode: number;
  error: string;
  message: string;
  issues?: ValidationIssue[];
}
