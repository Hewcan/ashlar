import type { Board } from '@ashlar/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TrashSettings } from '../src/components/settings/trash.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('lists the deleted tasks and restores them', async () => {
  let items = [{ id: '1', key: 'WEB-1', title: 'Borrada' }];
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith('/restore')) items = [];
    return Response.json({ items, total: items.length, nextCursor: null });
  });
  vi.stubGlobal('fetch', fetch);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TrashSettings board={{ key: 'WEB' } as Board} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText('Borrada')).toBeTruthy();
  expect(fetch.mock.calls[0]![0]).toContain('deleted=true');
  fireEvent.click(screen.getByRole('button', { name: 'Restore WEB-1' }));
  expect(await screen.findByText('The trash is empty.')).toBeTruthy();
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/tasks/WEB-1/restore',
    expect.objectContaining({ method: 'POST' }),
  );
});
