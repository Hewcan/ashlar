import type { TaskSummary } from '@ashlar/shared';
import { expect, it } from 'vitest';
import {
  applyMove,
  dragAcross,
  dropOn,
  groupByStatus,
  positionIn,
  sendTo,
  suggestKey,
} from '../src/lib/order.ts';
import { makeTask, statuses } from './fixtures.ts';

const [todo, doing] = statuses;
const keysIn = (tasks: TaskSummary[], status: string) => groupByStatus(statuses, tasks)[status];
const tasks = [
  makeTask('WEB-1', { rank: 'b' }),
  makeTask('WEB-2', { rank: 'B' }),
  makeTask('WEB-3', { rank: 'a', status: doing! }),
];

it('groups by status and orders ranks as plain strings', () => {
  expect(keysIn(tasks, todo!.id)).toEqual(['WEB-2', 'WEB-1']);
  expect(keysIn(tasks, doing!.id)).toEqual(['WEB-3']);
});

it('builds the move payload from the dropped position', () => {
  const columns = groupByStatus(statuses, tasks);
  const across = dragAcross(columns, 'WEB-1', 'WEB-3');
  expect(positionIn(across[doing!.id]!, 'WEB-1')).toEqual({ before: 'WEB-3' });
  expect(positionIn(dropOn(across, 'WEB-1', 'WEB-3')[doing!.id]!, 'WEB-1')).toEqual({
    after: 'WEB-3',
  });
  expect(positionIn(sendTo(columns, 'WEB-3', todo!.id)[todo!.id]!, 'WEB-3')).toEqual({
    after: 'WEB-1',
  });
  expect(positionIn(['WEB-1'], 'WEB-1')).toEqual({});
});

it('places a moved task optimistically', () => {
  const move = (request: object) =>
    keysIn(applyMove(tasks, 'WEB-3', request, { status: todo! }), todo!.id);
  expect(move({ before: 'WEB-2' })).toEqual(['WEB-3', 'WEB-2', 'WEB-1']);
  expect(move({ before: 'WEB-1' })).toEqual(['WEB-2', 'WEB-3', 'WEB-1']);
  expect(move({ after: 'WEB-2' })).toEqual(['WEB-2', 'WEB-3', 'WEB-1']);
  expect(move({})).toEqual(['WEB-2', 'WEB-1', 'WEB-3']);
});

it('suggests a board key from its name', () => {
  expect(suggestKey('Página web')).toBe('PW');
  expect(suggestKey('Ashlar')).toBe('ASHL');
});
