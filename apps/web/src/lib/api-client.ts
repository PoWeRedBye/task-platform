import createClient from 'openapi-fetch';

import type {
  ApiErrorResponse,
  CreateTaskRequest,
  HealthResponse,
  TaskDto,
  paths,
} from '@task-platform/api-types-generator';

const DEFAULT_TIMEOUT_MS = 10_000;

/** Error with a message that is safe to show to users. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly issues: NonNullable<ApiErrorResponse['issues']> = [],
    /** API request id (x-request-id), to find the request in the logs. */
    readonly requestId: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClient {
  getHealth(signal?: AbortSignal): Promise<HealthResponse>;
  listTasks(signal?: AbortSignal): Promise<TaskDto[]>;
  createTask(input: CreateTaskRequest): Promise<TaskDto>;
  deleteTask(id: string): Promise<void>;
}

type Fetch = typeof fetch;

export interface ApiClientAuth {
  /** Current access token, or null when signed out (the request is then sent without one). */
  getAccessToken: () => string | null;
  /** Called when the API rejects the token (expired or revoked), before the error is thrown. */
  onUnauthorized?: () => void;
}

/** The part of an openapi-fetch result this client needs (success and error variants both fit). */
interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/**
 * Typed client generated from the API's OpenAPI document (paths, bodies and responses are
 * checked at compile time), plus timeouts and user-facing error messages.
 */
export function createApiClient(
  baseUrl: string,
  fetchImpl: Fetch = (input, init) => fetch(input, init),
  auth?: ApiClientAuth,
): ApiClient {
  const client = createClient<paths>({
    baseUrl: trimTrailingSlashes(baseUrl),
    fetch: (request) => {
      const token = auth?.getAccessToken();
      if (token) request.headers.set('authorization', `Bearer ${token}`);
      return fetchImpl(request);
    },
  });

  async function send<T>(
    perform: (signal: AbortSignal) => Promise<FetchResult<T>>,
    callerSignal?: AbortSignal,
  ): Promise<T> {
    const timeout = AbortSignal.timeout(DEFAULT_TIMEOUT_MS);
    const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;

    let result: FetchResult<T>;
    try {
      result = await perform(signal);
    } catch (error) {
      if (callerSignal?.aborted) throw error;
      throw new ApiError(
        timeout.aborted
          ? 'The server took too long to respond.'
          : 'Cannot reach the server. Check your connection.',
        null,
      );
    }

    if (result.response.status === 401) auth?.onUnauthorized?.();
    if (!result.response.ok) throw toApiError(result.response, result.error);
    // Typed by the generated paths; undefined only for 204 No Content (deleteTask).
    return result.data as T;
  }

  return {
    getHealth: (signal) => send((s) => client.GET('/health', { signal: s }), signal),
    listTasks: (signal) => send((s) => client.GET('/tasks', { signal: s }), signal),
    createTask: (input) => send((s) => client.POST('/tasks', { body: input, signal: s })),
    deleteTask: async (id) => {
      await send((s) => client.DELETE('/tasks/{id}', { params: { path: { id } }, signal: s }));
    },
  };
}

/** Linear-time equivalent of `url.replace(/\/+$/, '')` (the regex backtracks on long slash runs). */
export function trimTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === '/') end -= 1;
  return url.slice(0, end);
}

function toApiError(response: Response, body: unknown): ApiError {
  const { status } = response;
  const requestId = response.headers.get('x-request-id');
  // openapi-fetch parses JSON error bodies; anything else (e.g. a proxy HTML page) arrives as text.
  const payload: Partial<ApiErrorResponse> =
    typeof body === 'object' && body !== null ? (body as Partial<ApiErrorResponse>) : {};
  let message = userMessage(status, payload);
  // Server errors are the ones worth reporting: give the user something to quote.
  if (status >= 500 && requestId) message = `${message} (Reference: ${requestId})`;
  return new ApiError(message, status, payload.issues ?? [], requestId);
}

function userMessage(status: number, payload: Partial<ApiErrorResponse>): string {
  if (status >= 500) return 'The server had a problem. Please try again shortly.';
  if (status === 401) return 'Your session has expired. Please sign in again.';
  return payload.issues?.[0]?.message ?? payload.message ?? `Request failed (${status})`;
}

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

/** Client without credentials, for public endpoints (health). */
export const publicApiClient = createApiClient(API_URL);
