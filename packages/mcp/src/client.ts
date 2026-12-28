import type { Problem } from '@ashlar/shared';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** There was no answer: Ashlar or the network is down. */
export class UnreachableError extends Error {}

/** The API answered with an error. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

/** Minimal REST client: it knows nothing about tasks, only how to talk to the API. */
export class AshlarClient {
  readonly #baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly apiKey: string,
    private readonly fetchImpl: FetchLike = fetch,
  ) {
    this.#baseUrl = baseUrl.replace(/\/+$/, '');
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.#baseUrl}/api/v1${path}`, {
        method,
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      // fetch only says "fetch failed": the reason, such as an unknown CA, is in the cause.
      const { message, cause } = error as Error;
      const reason = cause instanceof Error ? `${message} (${cause.message})` : message;
      throw new UnreachableError(`Cannot reach Ashlar at ${this.#baseUrl}: ${reason}`);
    }
    const data: unknown = await response.json().catch(() => undefined);
    if (!response.ok) {
      const problem = data as Problem | undefined;
      throw new ApiError(describe(response.status, problem), response.status, problem?.code);
    }
    return data as T;
  }

  get = <T>(path: string) => this.request<T>('GET', path);
  post = <T>(path: string, body?: unknown) => this.request<T>('POST', path, body);
  put = <T>(path: string, body?: unknown) => this.request<T>('PUT', path, body);
  patch = <T>(path: string, body?: unknown) => this.request<T>('PATCH', path, body);
}

/** One line that tells the model what went wrong and, if possible, how to fix it. */
function describe(status: number, problem?: Problem): string {
  if (!problem?.code) return `Ashlar answered HTTP ${status}`;
  const fields = problem.errors?.map(({ path, message }) => `${path}: ${message}`).join('; ');
  return [`${problem.code}: ${problem.detail ?? problem.title}`, fields]
    .filter(Boolean)
    .join(' — ');
}
