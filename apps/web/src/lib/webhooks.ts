import type { WebhookEvent, WebhookRule } from '@ashlar/shared';

export type RuleDraft = Omit<WebhookRule, 'id'>;

export const EVENT_LABELS: Record<WebhookEvent, string> = {
  'task.created': 'Tarea creada',
  'task.updated': 'Tarea editada',
  'task.status_changed': 'Cambio de estado',
  'comment.added': 'Comentario añadido',
  'sprint.started': 'Sprint iniciado',
  'sprint.closed': 'Sprint cerrado',
  'task.cleanup_due': 'Limpieza pendiente',
};

export const eventText = (event: string) =>
  event === 'webhook.test' ? 'Prueba' : (EVENT_LABELS[event as WebhookEvent] ?? event);

export const hasStatusFields = (event: WebhookEvent) => event === 'task.status_changed';

export const hasTaskFields = (event: WebhookEvent) =>
  ['task.created', 'task.updated', 'task.status_changed', 'comment.added'].includes(event);

/** Drops the conditions that the event of the rule does not accept. */
export function cleanRule(rule: RuleDraft): RuleDraft {
  const status = hasStatusFields(rule.event);
  const task = hasTaskFields(rule.event);
  return {
    event: rule.event,
    fromStatusId: status ? rule.fromStatusId : null,
    toStatusId: status ? rule.toStatusId : null,
    labelId: task ? rule.labelId : null,
    assignee: task ? rule.assignee : null,
    ignoreApiKeyId: rule.ignoreApiKeyId,
  };
}

/** Id (or assignee slug) to display name. */
export interface RuleNames {
  statuses: Map<string, string>;
  labels: Map<string, string>;
  assignees: Map<string, string>;
  apiKeys: Map<string, string>;
}

const SENTENCES: Record<Exclude<WebhookEvent, 'task.status_changed'>, string> = {
  'task.created': 'Cuando se cree una tarea',
  'task.updated': 'Cuando se edite una tarea',
  'comment.added': 'Cuando se comente una tarea',
  'sprint.started': 'Cuando empiece un sprint',
  'sprint.closed': 'Cuando se cierre un sprint',
  'task.cleanup_due': 'Cuando toque limpiar una tarea',
};

export function describeRule(rule: RuleDraft, names: RuleNames): string {
  const name = (map: Map<string, string>, id: string) => map.get(id) ?? '(desconocido)';
  const from = rule.fromStatusId && name(names.statuses, rule.fromStatusId);
  const to = rule.toStatusId && name(names.statuses, rule.toStatusId);

  let text: string;
  if (rule.event !== 'task.status_changed') text = SENTENCES[rule.event];
  else if (from && to) text = `Cuando una tarea pase de ${from} a ${to}`;
  else if (from) text = `Cuando una tarea salga de ${from}`;
  else if (to) text = `Cuando una tarea pase a ${to}`;
  else text = 'Cuando una tarea cambie de estado';

  const conditions = [
    rule.labelId && `etiqueta ${name(names.labels, rule.labelId)}`,
    rule.assignee && `responsable ${name(names.assignees, rule.assignee)}`,
  ].filter(Boolean);
  if (conditions.length) text += ` con ${conditions.join(' y ')}`;
  if (rule.ignoreApiKeyId) {
    text += `, salvo cambios de la API key ${name(names.apiKeys, rule.ignoreApiKeyId)}`;
  }
  return text;
}
