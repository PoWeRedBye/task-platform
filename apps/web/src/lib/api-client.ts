import type {
  ApiErrorResponse,
  CreateTaskInput,
  HealthResponse,
  TaskDto,
} from '@task-platform/shared';

const DEFAULT_TIMEOUT_MS = 10_000;

/** Error with a message that is safe to show to users. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly issues: ApiErrorResponse['issues'] = [],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClient {
  getHealth(signal?: AbortSignal): Promise<HealthResponse>;
  listTasks(signal?: AbortSignal): Promise<TaskDto[]>;
  createTask(input: CreateTaskInput): Promise<TaskDto>;
}

type Fetch = typeof fetch;

export function createApiClient(
  baseUrl: string,
  fetchImpl: Fetch = (input, init) => fetch(input, init),
): ApiClient {
  const root = baseUrl.replace(/\/+$/, '');

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const timeout = AbortSignal.timeout(DEFAULT_TIMEOUT_MS);
    const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;

    let response: Response;
    try {
      response = await fetchImpl(`${root}${path}`, {
        ...init,
        signal,
        headers: {
          Accept: 'application/json',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
      });
    } catch (error) {
      if (init.signal?.aborted) throw error;
      throw new ApiError(
        timeout.aborted
          ? 'The server took too long to respond.'
          : 'Cannot reach the server. Check your connection.',
        null,
      );
    }

    if (!response.ok) throw await toApiError(response);
    return (await response.json()) as T;
  }

  return {
    getHealth: (signal) => request<HealthResponse>('/health', { signal }),
    listTasks: (signal) => request<TaskDto[]>('/tasks', { signal }),
    createTask: (input) =>
      request<TaskDto>('/tasks', { method: 'POST', body: JSON.stringify(input) }),
  };
}

async function toApiError(response: Response): Promise<ApiError> {
  let body: Partial<ApiErrorResponse> = {};
  try {
    body = (await response.json()) as Partial<ApiErrorResponse>;
  } catch {
    // Non-JSON error body (e.g. a proxy error page): fall back to a generic message.
  }
  const message =
    response.status >= 500
      ? 'The server had a problem. Please try again shortly.'
      : (body.issues?.[0]?.message ?? body.message ?? `Request failed (${response.status})`);
  return new ApiError(message, response.status, body.issues ?? []);
}

export const apiClient = createApiClient(
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000',
);
