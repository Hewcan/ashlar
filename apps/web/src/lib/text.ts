import type { Activity, Actor, MergeStatus, Priority, StatusCategory } from '@ashlar/shared';

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: 'Baja',
  medium: 'Media',
  high: 'Alta',
  urgent: 'Urgente',
};

export const CATEGORY_LABELS: Record<StatusCategory, string> = {
  backlog: 'Backlog',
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

const FIELD_LABELS: Record<string, string> = {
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
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export function changeText({ field, from, to }: Activity['changes'][number]): string {
  const label = FIELD_LABELS[field] ?? field;
  if (field === 'description') return `${label}: modificada`;
  return `${label}: ${valueText(field, from)} → ${valueText(field, to)}`;
}
