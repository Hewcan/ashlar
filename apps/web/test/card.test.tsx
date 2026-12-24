import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { TaskCardContent } from '../src/components/board/card.tsx';
import { makeTask, statuses } from './fixtures.ts';

afterEach(cleanup);

it('describes a card, flagging work in progress without recent changes', () => {
  render(
    <TaskCardContent
      task={makeTask('WEB-7', { priority: 'urgent', commentCount: 2, status: statuses[1]! })}
    />,
  );
  expect(screen.getByRole('button', { name: 'Tarea WEB-7' })).toBeTruthy();
  expect(screen.getByText('Prioridad urgente')).toBeTruthy();
  expect(screen.getByText('Parada')).toBeTruthy();
});
