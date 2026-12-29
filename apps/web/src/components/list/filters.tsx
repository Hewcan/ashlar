import { PRIORITIES } from '@ashlar/shared';
import type { Agent, Board, Sprint } from '@ashlar/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../lib/i18n.ts';
import type { ListSearch } from '../../lib/list.ts';
import { Input, Select } from '../ui.tsx';

const DEBOUNCE_MS = 300;

/** Text box that reports its value once the user pauses. */
export function SearchText({
  value,
  placeholder,
  onChange,
}: {
  value: string;
  placeholder: string;
  /** Must be stable: a new function restarts the wait. */
  onChange: (value: string) => void;
}) {
  const [text, setText] = useState(value);
  const sent = useRef(value);

  useEffect(() => {
    // The URL changed from outside, for instance with the back button.
    if (value !== sent.current) {
      sent.current = value;
      setText(value);
    }
  }, [value]);

  useEffect(() => {
    if (text === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = text;
      onChange(text);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, onChange]);

  return (
    <Input
      type="search"
      aria-label={t.board.filterByText}
      placeholder={placeholder}
      maxLength={200}
      className="sm:!w-56"
      value={text}
      onChange={(event) => setText(event.target.value)}
    />
  );
}

export function ListFilters({
  search,
  board,
  agents,
  sprints,
  onChange,
  collapsed,
}: {
  search: ListSearch;
  /** Small screens: everything but the search box goes into a disclosure. */
  collapsed: boolean;
  board: Board;
  agents: Agent[];
  sprints: Sprint[];
  onChange: (change: ListSearch) => void;
}) {
  const filters: [keyof ListSearch, string, (readonly [string, string])[]][] = [
    ['status', t.list.allStatuses, board.statuses.map((status) => [status.id, status.name])],
    ['priority', t.list.allPriorities, PRIORITIES.map((item) => [item, t.priorities[item]])],
    ['label', t.board.allLabels, board.labels.map((label) => [label.name, label.name])],
    [
      'assignee',
      t.board.anyAssignee,
      [
        ['none', t.common.unassigned],
        ['user', t.common.me],
        ...agents.map((agent) => [agent.slug, agent.name] as const),
      ],
    ],
    [
      'sprint',
      t.list.anySprint,
      [
        ['active', t.common.activeSprint],
        ['next', t.common.nextSprint],
        ['none', t.list.noSprint],
        ...sprints
          .filter((sprint) => sprint.status === 'closed')
          .map((sprint) => [sprint.id, sprint.name] as const),
      ],
    ],
  ];

  const changeText = useCallback((q: string) => onChange({ q }), [onChange]);
  const active = filters.filter(([name]) => search[name]).length;
  const selects = filters.map(([name, any, options]) => (
    <Select
      key={name}
      aria-label={t.list.filterBy(any)}
      className={collapsed ? '' : '!w-auto max-w-full'}
      value={search[name] ?? ''}
      onChange={(event) => onChange({ [name]: event.target.value })}
    >
      <option value="">{any}</option>
      {options.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </Select>
  ));

  return (
    <search className="flex flex-wrap gap-2">
      <SearchText value={search.q ?? ''} placeholder={t.list.search} onChange={changeText} />
      {collapsed ? (
        <details className="w-full">
          <summary className="flex min-h-9 cursor-pointer items-center rounded-lg border border-border bg-surface px-3">
            {t.list.filters}
            {active > 0 && ` (${active})`}
          </summary>
          <div className="mt-2 space-y-2">{selects}</div>
        </details>
      ) : (
        selects
      )}
    </search>
  );
}
