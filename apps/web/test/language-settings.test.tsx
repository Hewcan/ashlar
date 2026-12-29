import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LanguageSettings } from '../src/components/settings/language.tsx';
import { setLanguage, useLanguage } from '../src/lib/i18n.ts';

const client = new QueryClient();

/** Mounted again when the language changes, like the whole interface in main.tsx. */
function App() {
  return (
    <QueryClientProvider client={client}>
      <LanguageSettings key={useLanguage()} />
    </QueryClientProvider>
  );
}

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await setLanguage('en');
});

it('saves the language and applies it at once, keeping the focus', async () => {
  const fetch = vi.fn(async () => Response.json({ language: 'de' }));
  vi.stubGlobal('fetch', fetch);
  render(<App />);
  fireEvent.change(screen.getByLabelText('Interface language'), { target: { value: 'de' } });
  const select = await screen.findByLabelText<HTMLSelectElement>('Sprache der Oberfläche');
  expect(select.value).toBe('de');
  expect(document.activeElement).toBe(select);
  expect(fetch).toHaveBeenCalledWith(
    '/api/v1/auth/language',
    expect.objectContaining({ method: 'PUT', body: '{"language":"de"}' }),
  );
});

it('keeps the language when it cannot be saved', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 502 }));
  render(<App />);
  fireEvent.change(screen.getByLabelText('Interface language'), { target: { value: 'de' } });
  expect(await screen.findByText('The server has failed. Try again later.')).toBeTruthy();
  expect(screen.getByLabelText<HTMLSelectElement>('Interface language').value).toBe('en');
});
