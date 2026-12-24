import createClient from 'openapi-fetch';

import type {
  ApiErrorResponse,
  CreateTaskRequest,
  HealthResponse,
  TaskDto,
  paths,
} from '@task-platform/api-types-generator';

const DEFAULT_TIMEOUT_MS = 10_000;
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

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

/** One page of tasks, newest first. */
export interface TaskPage {
  tasks: TaskDto[];
  /** Cursor of the next page, or null on the last page. */
  nextCursor: string | null;
}

export interface ApiClient {
  getHealth(signal?: AbortSignal): Promise<HealthResponse>;
  /** One page of the caller's tasks; `cursor` is the previous page's `nextCursor` (null: first). */
  listTasks(cursor: string | null, signal?: AbortSignal): Promise<TaskPage>;
  createTask(input: CreateTaskRequest): Promise<TaskDto>;
  deleteTask(id: string): Promise<void>;
}

/** How a client gets and renews the signed-in user's access token. */
export interface ClientAuth {
  /** Current access token, or null when signed out (the request is then sent without one). */
  getAccessToken: () => string | null;
  /**
   * Called with the token the API rejected (expired or revoked). Resolves to a renewed token to
   * retry the request with once, or to null when the user has to sign in again.
   */
  renewAccessToken: (rejectedToken: string) => Promise<string | null>;
}

/** The part of an openapi-fetch result a client needs (success and error variants both fit). */
interface FetchResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

type Perform<T> = (init: {
  signal: AbortSignal;
  headers: Record<string, string>;
}) => Promise<FetchResult<T>>;

/** Sends one openapi-fetch request with the token, a timeout and one renewal on 401. */
export type Send = <T>(
  perform: Perform<T>,
  callerSignal?: AbortSignal,
) => Promise<{ data: T; response: Response }>;

/**
 * The request handling every service client shares: the access token, a timeout, one retry with
 * a renewed token after 401, and user-facing error messages (ApiError).
 */
export function createSender(auth?: ClientAuth): Send {
  async function attempt<T>(
    perform: Perform<T>,
    signal: AbortSignal,
    timeout: AbortSignal,
    callerSignal: AbortSignal | undefined,
    token: string | null,
  ): Promise<FetchResult<T>> {
    const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
    try {
      return await perform({ signal, headers });
    } catch (error) {
      if (callerSignal?.aborted) throw error;
      throw new ApiError(
        timeout.aborted
          ? 'The server took too long to respond.'
          : 'Cannot reach the server. Check your connection.',
        null,
      );
    }
  }

  return async function send<T>(
    perform: Perform<T>,
    callerSignal?: AbortSignal,
  ): Promise<{ data: T; response: Response }> {
    const timeout = AbortSignal.timeout(DEFAULT_TIMEOUT_MS);
    const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
    const token = auth?.getAccessToken() ?? null;

    let result = await attempt(perform, signal, timeout, callerSignal, token);
    if (result.response.status === 401 && token && auth) {
      // The token expired or was revoked: renew once and retry with the new token.
      const renewed = await auth.renewAccessToken(token);
      if (renewed && renewed !== token) {
        result = await attempt(perform, signal, timeout, callerSignal, renewed);
      }
    }
    if (!result.response.ok) throw toApiError(result.response, result.error);
    // Typed by the generated paths; undefined only for 204 No Content (deletes).
    return { data: result.data as T, response: result.response };
  };
}

/**
 * Typed client generated from the API's OpenAPI document (paths, bodies and responses are
 * checked at compile time), plus timeouts and user-facing error messages.
 */
export function createApiClient(auth?: ClientAuth): ApiClient {
  const client = createClient<paths>({
    baseUrl: trimTrailingSlashes(API_URL),
    // Resolved per request, not captured once, so the global fetch can be replaced (tests).
    fetch: (request) => fetch(request),
  });
  const send = createSender(auth);

  return {
    getHealth: async (signal) => (await send((init) => client.GET('/health', init), signal)).data,
    listTasks: async (cursor, signal) => {
      const query = cursor === null ? {} : { cursor };
      const { data, response } = await send(
        (init) => client.GET('/tasks', { ...init, params: { query } }),
        signal,
      );
      return { tasks: data, nextCursor: response.headers.get('x-next-cursor') };
    },
    createTask: async (input) =>
      (await send((init) => client.POST('/tasks', { ...init, body: input }))).data,
    deleteTask: async (id) => {
      await send((init) => client.DELETE('/tasks/{id}', { ...init, params: { path: { id } } }));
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
  const payload: Partial<ApiErrorResponse> = typeof body === 'object' && body !== null ? body : {};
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

/** Client without credentials, for public endpoints (health). */
export const publicApiClient = createApiClient();
