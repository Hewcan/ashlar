import type { Status, TaskSummary } from '@ashlar/shared';

export const statuses: Status[] = [
  { id: 's-todo', name: 'Por hacer', category: 'todo', color: '#C99A2E', position: 0 },
  { id: 's-doing', name: 'En curso', category: 'in_progress', color: '#C2562B', position: 1 },
];

export const makeTask = (key: string, changes: Partial<TaskSummary> = {}): TaskSummary => ({
  id: key,
  key,
  board: 'WEB',
  title: `Tarea ${key}`,
  status: statuses[0]!,
  priority: 'medium',
  labels: [],
  assignee: null,
  estimate: null,
  branch: null,
  prUrl: null,
  mergeStatus: 'unknown',
  sprint: null,
  commentCount: 0,
  rank: 'a',
  version: 1,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  startedAt: null,
  doneAt: null,
  ...changes,
});
