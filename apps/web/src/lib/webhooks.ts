import type { WebhookEvent, WebhookRule } from '@ashlar/shared';
import { t } from './i18n.ts';

export type RuleDraft = Omit<WebhookRule, 'id'>;

export const eventText = (event: string) =>
  event === 'webhook.test' ? t.webhooks.test : (t.webhooks.events[event as WebhookEvent] ?? event);

export const hasStatusFields = (event: WebhookEvent) => event === 'task.status_changed';

export const hasTaskFields = (event: WebhookEvent) =>
  ['task.created', 'task.updated', 'task.status_changed', 'task.deleted', 'comment.added'].includes(
    event,
  );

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

export function describeRule(rule: RuleDraft, names: RuleNames): string {
  const texts = t.ruleText;
  const name = (map: Map<string, string>, id: string) => map.get(id) ?? texts.unknown;
  const from = rule.fromStatusId && name(names.statuses, rule.fromStatusId);
  const to = rule.toStatusId && name(names.statuses, rule.toStatusId);

  let text: string;
  if (rule.event !== 'task.status_changed') text = texts.events[rule.event];
  else if (from && to) text = texts.moved(from, to);
  else if (from) text = texts.left(from);
  else if (to) text = texts.entered(to);
  else text = texts.changed;

  const conditions = [
    rule.labelId && texts.label(name(names.labels, rule.labelId)),
    rule.assignee && texts.assignee(name(names.assignees, rule.assignee)),
  ].filter((condition) => condition !== null);
  if (conditions.length) text += texts.conditions(conditions);
  if (rule.ignoreApiKeyId) text += texts.ignoring(name(names.apiKeys, rule.ignoreApiKeyId));
  return text;
}
