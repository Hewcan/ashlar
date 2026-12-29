import type { Priority, TaskQuery } from '@ashlar/shared';

// Repeated here (and only typed against the contract) because the router imports this file:
// a value import would put the whole schema library in the first download.
const PRIORITIES: readonly string[] = ['low', 'medium', 'high', 'urgent'] satisfies Priority[];
const SORTS: readonly string[] = [
  'rank',
  'key',
  'title',
  'priority',
  'status',
  'createdAt',
  'updatedAt',
] satisfies TaskQuery['sort'][];

export const LIST_FILTERS = ['q', 'status', 'priority', 'label', 'assignee', 'sprint'] as const;
export type ListSort = NonNullable<TaskQuery['sort']>;

export type ListSearch = Partial<Record<(typeof LIST_FILTERS)[number], string>> & {
  sort?: ListSort;
  order?: 'desc';
};

export const PAGE_SIZE = 50;

/** Reads the filters of the URL, dropping anything the API would reject. */
export function parseListSearch(raw: Record<string, unknown>): ListSearch {
  const search: ListSearch = {};
  for (const name of LIST_FILTERS) {
    const value = raw[name];
    // The router turns `?q=12` into a number.
    if (['string', 'number', 'boolean'].includes(typeof value) && value !== '') {
      search[name] = String(value);
    }
  }
  if (search.q) search.q = search.q.slice(0, 200);
  if (search.priority && !PRIORITIES.includes(search.priority)) {
    delete search.priority;
  }
  if (SORTS.includes(raw.sort as string)) search.sort = raw.sort as ListSort;
  if (raw.order === 'desc') search.order = 'desc';
  return search;
}

export type BoardSearch = Pick<ListSearch, 'q' | 'label' | 'assignee'> & {
  /** Without it, a board with sprints only shows the active one and the backlog. */
  scope?: 'all';
};

export function parseBoardSearch(raw: Record<string, unknown>): BoardSearch {
  const { q, label, assignee } = parseListSearch(raw);
  return {
    ...(q && { q }),
    ...(label && { label }),
    ...(assignee && { assignee }),
    ...(raw.scope === 'all' && { scope: 'all' }),
  };
}

export function toTaskQuery(board: string, search: ListSearch, cursor = ''): URLSearchParams {
  const query = new URLSearchParams({ board, limit: String(PAGE_SIZE) });
  for (const name of [...LIST_FILTERS, 'sort', 'order'] as const) {
    const value = search[name];
    if (value) query.set(name, value);
  }
  if (cursor) query.set('cursor', cursor);
  return query;
}

/** A header click cycles ascending, descending and manual order. */
export function nextSort(search: ListSearch, column: ListSort): ListSearch {
  const { sort, order, ...filters } = search;
  if (sort !== column) return { ...filters, sort: column };
  return order ? filters : { ...filters, sort: column, order: 'desc' };
}
