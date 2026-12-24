import type { Problem } from '@ashlar/shared';

export class ApiError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.detail ?? problem.title);
  }
}

const MESSAGES: Record<string, string> = {
  unauthorized: 'La sesión ha caducado. Vuelve a entrar.',
  invalid_credentials: 'Usuario o contraseña incorrectos.',
  rate_limited: 'Demasiados intentos. Espera unos minutos.',
  validation_error: 'Revisa los datos: hay algún valor no válido.',
  not_found: 'No se ha encontrado.',
  network_error: 'No hay conexión con el servidor.',
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return MESSAGES[error.problem.code] ?? error.message;
  return 'Ha ocurrido un error inesperado.';
}

const fail = (status: number, code: string) =>
  new ApiError({ type: 'about:blank', title: 'Error', status, code });

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
    });
  } catch {
    throw fail(0, 'network_error');
  }
  const data: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    throw data && typeof data === 'object' && 'code' in data
      ? new ApiError(data as Problem)
      : fail(response.status, 'internal_error');
  }
  // An expired Cloudflare Access session answers with its own HTML page.
  if (data === undefined) throw fail(response.status, 'network_error');
  return data as T;
}
