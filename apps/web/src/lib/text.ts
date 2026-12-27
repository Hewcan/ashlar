import type {
  Activity,
  Actor,
  CleanupOutcome,
  MergeStatus,
  Priority,
  StatusCategory,
} from '@ashlar/shared';

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
  urgent: 'Urgente',
};

export const CATEGORY_LABELS: Record<StatusCategory, string> = {
  backlog: 'Backlog',
  blocked: 'Bloqueado',
  todo: 'Pendiente',
  in_progress: 'En curso',
  review: 'Revisión',
  done: 'Finalizado',
};

export const MERGE_LABELS: Record<MergeStatus, string> = {
  unknown: 'Sin comprobar',
  merged: 'Fusionada',
  unmerged: 'Sin fusionar',
};

const ACTOR_LABELS: Record<Actor['type'], string> = {
  user: 'Usuario',
  agent: 'Agente',
  api_key: 'API key',
  system: 'Sistema',
};

export const actorText = ({ type, name }: Actor) => `${name} (${ACTOR_LABELS[type]})`;

const dateFormat = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
export const formatDate = (iso: string) => dateFormat.format(new Date(iso));

const shortDate = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
/** Day and month, plus the year when it is not the current one. */
export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  const year = date.getFullYear();
  return year === new Date().getFullYear()
    ? shortDate.format(date)
    : `${shortDate.format(date)} ${year}`;
}

const ACTION_LABELS: Record<Activity['action'], string> = {
  created: 'creó la tarea',
  updated: 'editó la tarea',
  moved: 'movió la tarea',
  commented: 'comentó',
  claimed: 'reclamó la tarea',
  released: 'liberó la tarea',
  branch_cleaned: 'limpió la rama',
};

export const actionText = (action: Activity['action']) => ACTION_LABELS[action];

export const OUTCOME_LABELS: Record<CleanupOutcome, string> = {
  deleted: 'Borrada',
  not_found: 'No existía',
  skipped: 'Omitida',
  failed: 'Ha fallado',
};

/** Fields of `branch_cleaned`: they report a result, so there is no previous value. */
const CLEANUP_FIELDS = ['localBranch', 'remoteBranch', 'cleanupReason'];

const FIELD_LABELS: Record<string, string> = {
  localBranch: 'Rama local',
  remoteBranch: 'Rama remota',
  cleanupReason: 'Motivo',
  title: 'Título',
  description: 'Descripción',
  status: 'Estado',
  priority: 'Prioridad',
  labels: 'Etiquetas',
  assignee: 'Responsable',
  estimate: 'Estimación',
  branch: 'Rama',
  prUrl: 'URL del PR',
  mergeStatus: 'Fusión',
  sprint: 'Sprint',
};

function valueText(field: string, value: unknown): string {
  if (field === 'sprint' && value === null) return 'Backlog';
  if (value === null || value === undefined || value === '') return 'vacío';
  if (Array.isArray(value)) return value.length ? value.join(', ') : 'vacío';
  if (field === 'priority') return PRIORITY_LABELS[value as Priority] ?? String(value);
  if (field === 'mergeStatus') return MERGE_LABELS[value as MergeStatus] ?? String(value);
  if (field === 'localBranch' || field === 'remoteBranch') {
    return OUTCOME_LABELS[value as CleanupOutcome] ?? String(value);
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export function changeText({ field, from, to }: Activity['changes'][number]): string {
  const label = FIELD_LABELS[field] ?? field;
  if (field === 'description') return `${label}: modificada`;
  if (CLEANUP_FIELDS.includes(field)) return `${label}: ${valueText(field, to)}`;
  return `${label}: ${valueText(field, from)} → ${valueText(field, to)}`;
}
