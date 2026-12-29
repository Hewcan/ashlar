import { formatDate, formatShortDate } from '../../lib/text.ts';
import { t } from '../../lib/i18n.ts';
import { nextSort } from '../../lib/list.ts';
import type { ListSearch, ListSort } from '../../lib/list.ts';
import { AssigneeSelect, PrioritySelect, StatusSelect } from './cells.tsx';
import type { RowProps } from './cells.tsx';

interface Column {
  label: string;
  sort?: ListSort;
  title?: string;
}

const columns = (): Column[] => [
  { label: t.common.key, sort: 'key' },
  { label: t.common.title, sort: 'title' },
  { label: t.common.status, sort: 'status' },
  { label: t.common.priority, sort: 'priority' },
  { label: t.common.labels },
  { label: t.common.assignee },
  { label: t.common.sprint },
  { label: t.list.estimateShort, title: t.common.estimate },
  { label: t.common.updated, sort: 'updatedAt' },
];

const labelsText = ({ task }: RowProps) => task.labels.map((label) => label.name).join(', ');

function TitleButton({ task, onOpen }: RowProps) {
  return (
    <button type="button" onClick={onOpen} className="min-h-9 text-left break-words">
      {task.title}
    </button>
  );
}

export function TaskTable({
  rows,
  search,
  onSort,
}: {
  rows: RowProps[];
  search: ListSearch;
  onSort: (next: ListSearch) => void;
}) {
  return (
    // Bounded height keeps the horizontal scrollbar on screen when the columns do not fit.
    <div className="relative max-h-[calc(100dvh-13rem)] overflow-auto rounded-xl border border-border bg-surface [scrollbar-color:var(--text-muted)_transparent] [scrollbar-width:thin]">
      <table className="w-full text-left [&_select]:!border-transparent [&_select]:!bg-transparent [&_select]:bg-[position:right_0.125rem_center] [&_select]:!pr-5 [&_select]:!pl-0.5 [&_select:focus]:!border-border [&_select:focus]:!bg-bg [&_select:hover]:!border-border [&_select:hover]:!bg-bg">
        <thead className="sticky top-0 z-10 bg-surface">
          <tr className="border-b border-border">
            {columns().map(({ label, sort: column, title }) => {
              const sorted = column && search.sort === column;
              const descending = search.order === 'desc';
              return (
                <th
                  key={label}
                  aria-sort={sorted ? (descending ? 'descending' : 'ascending') : undefined}
                  title={title}
                  className="px-1.5 py-1 font-medium whitespace-nowrap"
                >
                  {column ? (
                    <button
                      type="button"
                      className="min-h-9 font-medium"
                      onClick={() => onSort(nextSort(search, column))}
                    >
                      {label} <span aria-hidden>{sorted && (descending ? '↓' : '↑')}</span>
                    </button>
                  ) : (
                    label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.task.id} className="border-b border-border last:border-0">
              <td className="px-1.5 py-1 whitespace-nowrap text-muted">{row.task.key}</td>
              <td className="min-w-40 px-1.5 py-1">
                <TitleButton {...row} />
              </td>
              <td className="px-1.5 py-1 [&_select]:!w-28">
                <StatusSelect {...row} />
              </td>
              <td className="px-1.5 py-1 [&_select]:!w-22">
                <PrioritySelect {...row} />
              </td>
              <td className="max-w-28 px-1.5 py-1 break-words">{labelsText(row)}</td>
              <td className="px-1.5 py-1 [&_select]:!w-32">
                <AssigneeSelect {...row} />
              </td>
              <td className="px-1.5 py-1 whitespace-nowrap" title={row.task.sprint?.name}>
                {row.task.sprint?.name.replace(/^Sprint /, '')}
              </td>
              <td className="px-1.5 py-1">{row.task.estimate}</td>
              <td
                className="px-1.5 py-1 text-xs whitespace-nowrap text-muted"
                title={formatDate(row.task.updatedAt)}
              >
                {formatShortDate(row.task.updatedAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TaskCards({ rows }: { rows: RowProps[] }) {
  return (
    <ul className="space-y-2">
      {rows.map((row) => (
        <li key={row.task.id} className="space-y-1 rounded-xl border border-border bg-surface p-3">
          <p className="text-xs text-muted">
            {[
              row.task.key,
              row.task.sprint?.name,
              row.task.estimate !== null && t.common.points(row.task.estimate),
              labelsText(row),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <TitleButton {...row} />
          <div className="flex flex-wrap gap-2">
            <StatusSelect {...row} />
            <PrioritySelect {...row} />
            <AssigneeSelect {...row} />
          </div>
          <p className="text-xs text-muted">
            {t.common.updated}: {formatDate(row.task.updatedAt)}
          </p>
        </li>
      ))}
    </ul>
  );
}
