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
): ApiClient {
  const client = createClient<paths>({
    baseUrl: trimTrailingSlashes(baseUrl),
    fetch: (request) => fetchImpl(request),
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

    if (!result.response.ok) throw toApiError(result.response.status, result.error);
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

function toApiError(status: number, body: unknown): ApiError {
  // openapi-fetch parses JSON error bodies; anything else (e.g. a proxy HTML page) arrives as text.
  const payload: Partial<ApiErrorResponse> =
    typeof body === 'object' && body !== null ? (body as Partial<ApiErrorResponse>) : {};
  const message =
    status >= 500
      ? 'The server had a problem. Please try again shortly.'
      : (payload.issues?.[0]?.message ?? payload.message ?? `Request failed (${status})`);
  return new ApiError(message, status, payload.issues ?? []);
}

export const apiClient = createApiClient(
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000',
);
