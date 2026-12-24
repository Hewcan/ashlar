import type { Status, TaskMove, TaskSummary } from '@ashlar/shared';

/** Task keys of each column, by status id. */
export type Columns = Record<string, string[]>;

const STALE_MS = 24 * 60 * 60 * 1000;

// Ranks are compared as plain strings; localeCompare would reorder them.
export const byRank = (a: { rank: string }, b: { rank: string }) =>
  a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0;

export function groupByStatus(
  statuses: readonly { id: string }[],
  tasks: readonly TaskSummary[],
): Columns {
  const columns: Columns = Object.fromEntries(statuses.map((status) => [status.id, []]));
  for (const task of [...tasks].sort(byRank)) columns[task.status.id]?.push(task.key);
  return columns;
}

/** `id` is either a column (status id) or a task key. */
export function columnOf(columns: Columns, id: string): string | undefined {
  if (id in columns) return id;
  return Object.keys(columns).find((column) => columns[column]!.includes(id));
}

/** Carries the dragged card into the column it is hovering. */
export function dragAcross(columns: Columns, key: string, overId: string): Columns {
  const from = columnOf(columns, key);
  const to = columnOf(columns, overId);
  if (!from || !to || from === to) return columns;
  const target = [...columns[to]!];
  const index = target.indexOf(overId);
  target.splice(index < 0 ? target.length : index, 0, key);
  return { ...columns, [from]: columns[from]!.filter((item) => item !== key), [to]: target };
}

/** Final position of a drop inside the column the card is already in. */
export function dropOn(columns: Columns, key: string, overId: string): Columns {
  const column = columnOf(columns, key);
  if (!column) return columns;
  const list = columns[column]!;
  const to = list.indexOf(overId);
  if (to < 0) return columns;
  const next = list.filter((item) => item !== key);
  next.splice(to, 0, key);
  return { ...columns, [column]: next };
}

/** Payload of POST /tasks/:key/move for the place the key has in `columns`. */
export function moveFor(columns: Columns, key: string): TaskMove | null {
  const status = columnOf(columns, key);
  if (!status) return null;
  const list = columns[status]!;
  const index = list.indexOf(key);
  const below = list[index + 1];
  const above = list[index - 1];
  if (below) return { status, before: below };
  if (above) return { status, after: above };
  return { status };
}

/** Local result of a move, with a provisional rank until the server answers. */
export function applyMove(
  tasks: readonly TaskSummary[],
  key: string,
  move: TaskMove,
  status: Status,
): TaskSummary[] {
  const column = tasks
    .filter((task) => task.status.id === status.id && task.key !== key)
    .sort(byRank);
  let above = column.at(-1);
  if (move.after) above = column.find((task) => task.key === move.after);
  if (move.before) above = column[column.findIndex((task) => task.key === move.before) - 1];
  // Sorts right after `above` and before any real rank that follows it.
  const rank = `${above?.rank ?? ''}\u0001`;
  const { position: _, ...ref } = status;
  return tasks.map((task) => (task.key === key ? { ...task, status: ref, rank } : task));
}

export const isStale = (task: TaskSummary, now = Date.now()) =>
  task.status.category === 'in_progress' && now - Date.parse(task.updatedAt) > STALE_MS;

export interface Filters {
  text: string;
  label: string;
  assignee: string;
}

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

export function matches(task: TaskSummary, { text, label, assignee }: Filters): boolean {
  if (text && !fold(`${task.key} ${task.title}`).includes(fold(text))) return false;
  if (label && !task.labels.some((item) => item.name === label)) return false;
  if (assignee === 'none') return !task.assignee;
  return !assignee || task.assignee?.slug === assignee;
}

export function suggestKey(name: string): string {
  const words = fold(name)
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
  const key = words.length > 1 ? words.map((word) => word[0]).join('') : (words[0] ?? '');
  return key.replace(/^[0-9]+/, '').slice(0, words.length > 1 ? 10 : 4);
}
