import { formatDate } from '../../lib/text.ts';
import { nextSort } from '../../lib/list.ts';
import type { ListSearch, ListSort } from '../../lib/list.ts';
import { AssigneeSelect, PrioritySelect, StatusSelect } from './cells.tsx';
import type { RowProps } from './cells.tsx';

const COLUMNS: [string, ListSort?][] = [
  ['Clave', 'key'],
  ['Título', 'title'],
  ['Estado', 'status'],
  ['Prioridad', 'priority'],
  ['Etiquetas'],
  ['Responsable'],
  ['Sprint'],
  ['Estimación'],
  ['Actualizada', 'updatedAt'],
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
    <div className="overflow-x-auto rounded-xl border border-border bg-surface">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-border">
            {COLUMNS.map(([label, column]) => {
              const sorted = column && search.sort === column;
              const descending = search.order === 'desc';
              return (
                <th
                  key={label}
                  aria-sort={sorted ? (descending ? 'descending' : 'ascending') : undefined}
                  className="px-2 py-1 font-medium whitespace-nowrap"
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
              <td className="px-2 py-1 whitespace-nowrap text-muted">{row.task.key}</td>
              <td className="min-w-52 px-2 py-1">
                <TitleButton {...row} />
              </td>
              <td className="px-2 py-1">
                <StatusSelect {...row} />
              </td>
              <td className="px-2 py-1">
                <PrioritySelect {...row} />
              </td>
              <td className="max-w-40 px-2 py-1">{labelsText(row)}</td>
              <td className="px-2 py-1">
                <AssigneeSelect {...row} />
              </td>
              <td className="px-2 py-1 whitespace-nowrap">{row.task.sprint?.name}</td>
              <td className="px-2 py-1">{row.task.estimate}</td>
              <td className="px-2 py-1 text-xs whitespace-nowrap text-muted">
                {formatDate(row.task.updatedAt)}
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
              row.task.estimate !== null && `${row.task.estimate} pt`,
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
          <p className="text-xs text-muted">Actualizada: {formatDate(row.task.updatedAt)}</p>
        </li>
      ))}
    </ul>
  );
}
