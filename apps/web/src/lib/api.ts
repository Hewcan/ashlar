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
  version_conflict: 'La tarea ha cambiado mientras la editabas. Se ha recargado.',
  board_not_archived: 'Archiva el tablero antes de borrarlo.',
  status_has_tasks: 'El estado tiene tareas: elige a qué estado moverlas.',
  last_status_of_category: 'Es el último estado de su categoría y no se puede quitar.',
  board_key_taken: 'Ya hay un tablero con esa clave.',
  name_taken: 'Ese nombre ya está en uso.',
  unknown_status: 'El estado ya no existe.',
  unknown_agent: 'El agente no existe.',
  already_claimed: 'Otra persona o agente ya tiene la tarea.',
  not_claimable: 'La tarea ya está en revisión o finalizada.',
  key_revoked: 'La API key está revocada.',
  no_access: 'Da acceso al menos a un tablero.',
  url_not_allowed: 'El host no está en WEBHOOK_ALLOWED_HOSTS.',
  unknown_label: 'La etiqueta ya no existe.',
  unknown_api_key: 'La API key no existe.',
  unknown_sprint: 'El sprint no existe o ya está cerrado.',
  sprints_disabled: 'Los sprints están desactivados en este tablero.',
  board_archived: 'El tablero está archivado.',
  branch_changed: 'La rama de la tarea ha cambiado. Recarga y vuelve a intentarlo.',
  unknown_push_service: 'El servicio de notificaciones de este navegador no está admitido.',
  unknown_task: 'La tarea de referencia ya no existe.',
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
