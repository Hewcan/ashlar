import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeTask, statuses } from './fixtures.ts';

const labels = [
  { id: 'l1', name: 'Diseño', color: '#000000' },
  { id: 'l2', name: 'Error', color: '#ffffff' },
];
const board = { key: 'WEB', name: 'Web', statuses, labels, sprintsEnabled: false };
const tasks = [
  makeTask('WEB-1', { labels: [labels[0]!] }),
  makeTask('WEB-2', { labels: [labels[1]!] }),
];
let sent: { path: string; method: string; body: Record<string, unknown> }[];
let sessionStatus: number;

beforeEach(() => {
  sent = [];
  sessionStatus = 200;
  // jsdom does not implement modal dialogs or scrolling.
  Element.prototype.scrollIntoView = () => {};
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.replace('/api/v1', '');
    if (init?.method && init.method !== 'GET') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      sent.push({ path, method: init.method, body });
      return Response.json(makeTask('WEB-3', { title: String(body.title) }));
    }
    if (path === '/auth/session') {
      return sessionStatus === 200
        ? Response.json({ username: 'admin', language: 'es' })
        : Response.json({ code: 'forbidden', status: sessionStatus }, { status: sessionStatus });
    }
    if (path.startsWith('/tasks?'))
      return Response.json({ items: tasks, total: 2, nextCursor: null });
    if (path === '/tasks/WEB-1') {
      const createdBy = { type: 'user', name: 'Yo' };
      return Response.json({ ...tasks[0], description: '', suggestedBranch: 'web-1', createdBy });
    }
    return Response.json(path === '/boards/WEB' ? board : []);
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Loads the application again, as the browser does, and returns its router. */
async function open(path: string) {
  vi.resetModules();
  window.history.replaceState(null, '', path);
  const { queryClient, router } = await import('../src/router.tsx');
  localStorage.setItem('ashlar-language', 'es');
  await (await import('../src/lib/i18n.ts')).restoreLanguage();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

it('keeps the filters in the URL and new tasks inherit them', async () => {
  const router = await open('/b/WEB?label=Dise%C3%B1o&assignee=user');
  const select = await screen.findByLabelText<HTMLSelectElement>('Filtrar por etiqueta');
  expect(select.value).toBe('Diseño');
  expect(screen.getByLabelText<HTMLSelectElement>(/responsable|asignad/i).value).toBe('user');

  fireEvent.change(select, { target: { value: 'Error' } });
  await waitFor(() =>
    expect(router.state.location.search).toEqual({ label: 'Error', assignee: 'user' }),
  );

  const title = screen.getByLabelText<HTMLInputElement>(/en Por hacer/, { selector: 'input' });
  fireEvent.change(title, { target: { value: 'Nueva' } });
  fireEvent.submit(title.form!);
  // The answer has neither the label nor the assignee, so the filters hide it.
  expect(await screen.findByText(/WEB-3, pero los filtros la ocultan/)).toBeTruthy();
  expect(sent[0]!.body).toMatchObject({ labels: ['Error'], assignee: 'user', status: 's-todo' });
});

it('only warns about a task that was hidden when it was created', async () => {
  await open('/b/WEB');
  const select = await screen.findByLabelText('Filtrar por etiqueta');
  const title = screen.getByLabelText<HTMLInputElement>(/en Por hacer/, { selector: 'input' });
  const create = async () => {
    fireEvent.change(title, { target: { value: 'Nueva' } });
    fireEvent.submit(title.form!);
    await waitFor(() => expect(title.value).toBe(''));
  };
  const filter = async (value: string) => {
    fireEvent.change(select, { target: { value } });
    const shown = value ? null : 'Tarea WEB-2';
    await waitFor(() => expect(screen.queryByText('Tarea WEB-2')?.textContent ?? null).toBe(shown));
  };
  const notice = () => screen.queryByText(/los filtros la ocultan/);

  await create();
  await filter('Diseño');
  expect(notice()).toBeNull();
  await create();
  expect(notice()).toBeTruthy();
  await filter('');
  expect(notice()).toBeNull();
  await filter('Diseño');
  expect(notice()).toBeNull();
});

it('does not inherit a label or an agent that only exist in the URL', async () => {
  await open('/b/WEB?label=Borrada&assignee=borrado');
  const select = await screen.findByLabelText<HTMLSelectElement>('Filtrar por etiqueta');
  expect(select.value).toBe('Borrada');
  const title = screen.getByLabelText<HTMLInputElement>(/en Por hacer/, { selector: 'input' });
  fireEvent.change(title, { target: { value: 'Nueva' } });
  fireEvent.submit(title.form!);
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]!.body).not.toHaveProperty('labels');
  expect(sent[0]!.body).not.toHaveProperty('assignee');
});

it('moves a task only after choosing where in a named dialog', async () => {
  await open('/b/WEB');
  const move = await screen.findByRole('button', { name: /^Mover WEB-1/ });
  fireEvent.keyDown(move, { key: 'ArrowDown' });
  fireEvent.click(move);
  const dialog = screen.getByRole('dialog', { name: /^Mover WEB-1/ });
  expect(sent).toEqual([]);
  fireEvent.click(within(dialog).getByRole('button', { name: 'En curso' }));
  await waitFor(() => expect(sent[0]?.path).toBe('/tasks/WEB-1/move'));
  expect(sent[0]!.body).toMatchObject({ status: 's-doing' });
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('adds a label with the keyboard', async () => {
  await open('/b/WEB?task=WEB-1');
  const input = await screen.findByRole<HTMLInputElement>(
    'combobox',
    { name: 'Añadir etiqueta' },
    { timeout: 5000 },
  );
  // Passing through with Tab does not open the list.
  act(() => input.focus());
  expect(input.getAttribute('aria-expanded')).toBe('false');

  fireEvent.keyDown(input, { key: 'ArrowDown' });
  const option = screen.getByRole('option', { name: 'Error', selected: true });
  expect(option.tabIndex).toBe(-1);
  expect(input.getAttribute('aria-activedescendant')).toBe(option.id);
  // Pressing the scrollbar must not take the focus, which would close the list.
  expect(fireEvent.mouseDown(screen.getByRole('listbox'))).toBe(false);

  // Escape closes the list and nothing else.
  expect(fireEvent.keyDown(input, { key: 'Escape' })).toBe(false);
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(fireEvent.keyDown(input, { key: 'Escape' })).toBe(true);

  fireEvent.change(input, { target: { value: 'err' } });
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  fireEvent.submit(input.form!);
  expect(screen.queryByRole('listbox')).toBeNull();
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]!.body).toMatchObject({ labels: ['Diseño', 'Error'] });
});

it('explains in the chosen language that a page does not exist', async () => {
  await open('/no/existe');
  expect(await screen.findByRole('heading', { name: 'Página no encontrada' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Ir a los tableros' }).getAttribute('href')).toBe('/');
});

it('explains why a page could not be opened', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  sessionStatus = 403;
  await open('/');
  expect(await screen.findByRole('heading', { name: 'Algo ha fallado' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Recargar la página' })).toBeTruthy();
});
