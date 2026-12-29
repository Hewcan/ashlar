import type {
  Activity,
  Actor,
  CleanupOutcome,
  MergeStatus,
  Priority,
  StatusCategory,
} from '@ashlar/shared';
import { language, t } from './i18n.ts';

export const actorText = ({ type, name }: Actor) => `${name} (${t.actors[type]})`;

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' });

/** Day and month, plus the year when it is not the current one. */
export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return date.toLocaleDateString(language, { day: 'numeric', month: 'short', year });
}

/** Name of an ISO weekday: 1 is Monday. */
export function weekdayName(day: number): string {
  // January 1st, 2024 was a Monday.
  const date = new Date(Date.UTC(2024, 0, day));
  const name = date.toLocaleDateString(language, { weekday: 'long', timeZone: 'UTC' });
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Fields of `branch_cleaned`: they report a result, so there is no previous value. */
const CLEANUP_FIELDS = ['localBranch', 'remoteBranch', 'cleanupReason'];

const fieldLabels = (): Record<string, string> => ({
  localBranch: t.common.localBranch,
  remoteBranch: t.common.remoteBranch,
  cleanupReason: t.task.reason,
  title: t.common.title,
  description: t.common.description,
  status: t.common.status,
  priority: t.common.priority,
  labels: t.common.labels,
  assignee: t.common.assignee,
  estimate: t.common.estimate,
  branch: t.common.branch,
  prUrl: t.task.prUrl,
  mergeStatus: t.task.merge,
  sprint: t.common.sprint,
  statusCategory: t.task.statusCategory,
});

function valueText(field: string, value: unknown): string {
  if (field === 'sprint' && value === null) return t.common.backlog;
  if (value === null || value === undefined || value === '') return t.common.empty;
  if (Array.isArray(value)) return value.length ? value.join(', ') : t.common.empty;
  if (field === 'priority') return t.priorities[value as Priority] ?? String(value);
  if (field === 'statusCategory') return t.categories[value as StatusCategory] ?? String(value);
  if (field === 'mergeStatus') return t.mergeStatuses[value as MergeStatus] ?? String(value);
  if (field === 'localBranch' || field === 'remoteBranch') {
    return t.branches.outcomes[value as CleanupOutcome] ?? String(value);
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export function changeText({ field, from, to }: Activity['changes'][number]): string {
  const label = fieldLabels()[field] ?? field;
  if (field === 'comment') return to === 'deleted' ? t.task.commentDeleted : t.task.commentEdited;
  if (field === 'description') return `${label}: ${t.task.modified}`;
  if (CLEANUP_FIELDS.includes(field)) return `${label}: ${valueText(field, to)}`;
  return `${label}: ${valueText(field, from)} → ${valueText(field, to)}`;
}
