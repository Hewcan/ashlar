import type { Problem } from '@ashlar/shared';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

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
      throw new Error(`Cannot reach Ashlar at ${this.#baseUrl}: ${(error as Error).message}`);
    }
    const data: unknown = await response.json().catch(() => undefined);
    if (!response.ok) throw new Error(describe(response.status, data as Problem | undefined));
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
