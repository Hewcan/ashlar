import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TaskDialog } from '../src/components/task/task-dialog.tsx';
import { makeTask, statuses } from './fixtures.ts';

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => () => {} }));

const author = { type: 'user', name: 'Yo' };
const comment = {
  id: 'c1',
  body: 'Publicado',
  author,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: null,
};
const board = { key: 'WEB', name: 'Web', statuses, labels: [], sprintsEnabled: false };
let respondToPost: ((response: Response) => void) | undefined;

beforeEach(() => {
  // jsdom does not implement modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      return new Promise<Response>((resolve) => (respondToPost = resolve));
    }
    const task = /\/tasks\/([^/]+)$/.exec(url)?.[1];
    if (task) {
      return Promise.resolve(
        Response.json({ ...makeTask(task), description: 'Original', createdBy: author }),
      );
    }
    if (url.endsWith('/comments')) return Promise.resolve(Response.json([comment]));
    return Promise.resolve(Response.json(url.includes('/boards/') ? board : []));
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = (taskKey: string) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TaskDialog taskKey={taskKey} />
    </QueryClientProvider>,
  );
const field = (name: string) => screen.findByLabelText<HTMLInputElement>(name);
const type = async (name: string, value: string) =>
  fireEvent.change(await field(name), { target: { value } });

it('keeps the drafts of a task after changing tab and closing it', async () => {
  const first = open('WEB-1');
  await type('Título', 'Título a medias');
  fireEvent.click(screen.getAllByRole('button', { name: 'Editar' })[0]!);
  await type('Descripción en Markdown', 'Descripción a medias');
  await type('Nuevo comentario', 'Comentario a medias');
  await screen.findByText('Publicado');
  fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
  await type('Editar comentario', 'Corrección a medias');

  fireEvent.click(screen.getByRole('tab', { name: 'Historial' }));
  expect(screen.queryByLabelText('Nuevo comentario')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Comentarios' }));
  expect((await field('Nuevo comentario')).value).toBe('Comentario a medias');
  first.unmount();

  const other = open('WEB-2');
  expect((await field('Título')).value).toBe('Tarea WEB-2');
  expect((await field('Nuevo comentario')).value).toBe('');
  other.unmount();

  open('WEB-1');
  expect((await field('Título')).value).toBe('Título a medias');
  expect((await field('Descripción en Markdown')).value).toBe('Descripción a medias');
  expect((await field('Nuevo comentario')).value).toBe('Comentario a medias');
  expect((await field('Editar comentario')).value).toBe('Corrección a medias');

  fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));
  expect((await field('Título')).value).toBe('Tarea WEB-1');
});

it('forgets a comment that finishes sending after closing the task', async () => {
  const first = open('WEB-3');
  await type('Nuevo comentario', 'Enviado');
  fireEvent.click(screen.getByRole('button', { name: 'Comentar' }));
  await waitFor(() => expect(respondToPost).toBeDefined());
  first.unmount();
  await act(async () => respondToPost!(Response.json(comment, { status: 201 })));

  open('WEB-3');
  await field('Nuevo comentario');
  await waitFor(() =>
    expect(screen.getByLabelText<HTMLInputElement>('Nuevo comentario').value).toBe(''),
  );
});
