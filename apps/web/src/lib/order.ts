import type { TaskMove, TaskSummary } from '@ashlar/shared';

/** Task keys of each list (kanban column or backlog section), by list id. */
export type Columns = Record<string, string[]>;

const STALE_MS = 24 * 60 * 60 * 1000;

// Ranks are compared as plain strings; localeCompare would reorder them.
export const byRank = (a: { rank: string }, b: { rank: string }) =>
  a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0;

/** Keys of every list in rank order. Tasks that belong to none of `ids` are left out. */
export function groupTasks(
  ids: readonly string[],
  tasks: readonly TaskSummary[],
  listOf: (task: TaskSummary) => string | undefined,
): Columns {
  const columns: Columns = Object.fromEntries(ids.map((id) => [id, []]));
  for (const task of [...tasks].sort(byRank)) columns[listOf(task) ?? '']?.push(task.key);
  return columns;
}

export const groupByStatus = (statuses: readonly { id: string }[], tasks: readonly TaskSummary[]) =>
  groupTasks(
    statuses.map((status) => status.id),
    tasks,
    (task) => task.status.id,
  );

/** `id` is either a list id or a task key. */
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

/** Takes the key out of its list and puts it at one end of `target`. */
export function sendTo(columns: Columns, key: string, target: string, toTop = false): Columns {
  const next = Object.fromEntries(
    Object.entries(columns).map(([id, list]) => [id, list.filter((item) => item !== key)]),
  );
  const list = next[target] ?? [];
  return { ...next, [target]: toTop ? [key, ...list] : [...list, key] };
}

/** `before` or `after` of POST /tasks/:key/move for the place the key has in its list. */
export function positionIn(
  list: readonly string[],
  key: string,
): Pick<TaskMove, 'before' | 'after'> {
  const index = list.indexOf(key);
  const below = list[index + 1];
  const above = list[index - 1];
  if (below) return { before: below };
  if (above) return { after: above };
  return {};
}

/** Local result of a move, with a provisional rank until the server answers. */
export function applyMove(
  tasks: readonly TaskSummary[],
  key: string,
  move: Pick<TaskMove, 'before' | 'after'>,
  patch: Partial<TaskSummary>,
): TaskSummary[] {
  const others = tasks.filter((task) => task.key !== key).sort(byRank);
  let above = others.at(-1);
  if (move.after) above = others.find((task) => task.key === move.after);
  if (move.before) above = others[others.findIndex((task) => task.key === move.before) - 1];
  // Sorts right after `above` and before any real rank that follows it.
  const rank = `${above?.rank ?? ''}\u0001`;
  return tasks.map((task) => (task.key === key ? { ...task, ...patch, rank } : task));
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
