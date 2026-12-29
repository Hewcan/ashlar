import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { queryClient, router } from '../src/router.tsx';
import { makeTask } from './fixtures.ts';

const task = (key: string, category: 'review' | 'blocked') =>
  makeTask(key, {
    board: key.split('-')[0]!,
    status: { id: category, name: category, category, color: '#000000' },
  });
const TASKS = [task('WEB-1', 'review'), task('OPS-2', 'review'), task('OPS-3', 'blocked')];

let requests: URLSearchParams[];

beforeEach(() => {
  requests = [];
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
  vi.stubGlobal('fetch', async (input: string) => {
    const { pathname, searchParams } = new URL(input, 'http://localhost');
    if (pathname === '/api/v1/auth/session') return Response.json({ language: 'en' });
    if (pathname !== '/api/v1/tasks') return Response.json([]);
    requests.push(searchParams);
    const items = TASKS.filter(
      (item) =>
        item.status.category === (searchParams.get('category') ?? item.status.category) &&
        item.title.includes(searchParams.get('q') ?? ''),
    );
    return Response.json({ items, total: items.length, nextCursor: null });
  });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

async function open(href: string) {
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  // Only a mounted router finishes a navigation.
  await act(() => router.navigate({ href }));
}

it('shows the tasks to review and the blocked ones of every board', async () => {
  await open('/pendientes');
  const review = within(await screen.findByRole('region', { name: 'Review' }));
  expect(await review.findByText('Tarea WEB-1')).toBeTruthy();
  expect(review.getByText('Tarea OPS-2')).toBeTruthy();
  expect(review.queryByText('Tarea OPS-3')).toBeNull();
  const blocked = within(screen.getByRole('region', { name: 'Blocked' }));
  expect(await blocked.findByText('Tarea OPS-3')).toBeTruthy();
  expect(requests.some((query) => query.has('board'))).toBe(false);
});

it('searches every board and keeps the text in the URL', async () => {
  await open('/buscar');
  const box = await screen.findByRole('searchbox');
  // The page left by the previous test may have asked for its categories.
  expect(requests.filter((query) => !query.has('category'))).toHaveLength(0);
  fireEvent.change(box, { target: { value: 'OPS' } });
  expect(await screen.findByText('Tarea OPS-2')).toBeTruthy();
  expect(screen.getByText('Tarea OPS-3')).toBeTruthy();
  expect(screen.queryByText('Tarea WEB-1')).toBeNull();
  expect(router.state.location.search).toEqual({ q: 'OPS' });
  expect(requests.some((query) => query.has('board'))).toBe(false);
});
