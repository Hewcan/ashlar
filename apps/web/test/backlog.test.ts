import type { Sprint } from '@ashlar/shared';
import { expect, it } from 'vitest';
import { backlogMove, sectionOf, sectionsFor } from '../src/lib/backlog.ts';
import { parseListSearch, toTaskQuery } from '../src/lib/list.ts';
import { sendTo } from '../src/lib/order.ts';
import { makeTask, statuses } from './fixtures.ts';

const all = [
  { id: 's-backlog', name: 'Backlog', category: 'backlog' as const, color: '#000000', position: 0 },
  ...statuses,
];
const active: Sprint = {
  id: 'sp-1',
  name: 'Sprint 1',
  status: 'active',
  startsAt: '2026-01-05T00:00:00Z',
  endsAt: '2026-01-12T00:00:00Z',
  closedAt: null,
};
const sections = sectionsFor(true, [active]);
const inBacklog = makeTask('WEB-1', { status: all[0]! });
const columns = { 'sp-1': ['WEB-2'], next: [], backlog: ['WEB-1'] };

it('lists the active and next sprint and the backlog', () => {
  expect(sections.map((section) => section.id)).toEqual(['sp-1', 'next', 'backlog']);
  expect(sectionOf(inBacklog, true)).toBe('backlog');
  expect(sectionsFor(false, []).map((section) => section.id)).toEqual(['open', 'backlog']);
});

it('moves a task into a sprint, changing its status as the server does', () => {
  const request = backlogMove(sendTo(columns, 'WEB-1', 'sp-1'), inBacklog, sections, all, true);
  expect(request?.move).toEqual({ sprint: 'sp-1', after: 'WEB-2' });
  expect(request?.patch.status.id).toBe('s-todo');
  expect(request?.patch.sprint?.id).toBe('sp-1');
  const next = backlogMove(sendTo(columns, 'WEB-1', 'next'), inBacklog, sections, all, true);
  expect(next?.move).toEqual({ sprint: 'next' });
});

it('turns the URL filters into the API query', () => {
  const search = parseListSearch({ q: 12, priority: 'nope', sort: 'title', order: 'desc', x: 'y' });
  expect(search).toEqual({ q: '12', sort: 'title', order: 'desc' });
  expect(toTaskQuery('WEB', search, 'abc').toString()).toBe(
    'board=WEB&limit=50&q=12&sort=title&order=desc&cursor=abc',
  );
});
