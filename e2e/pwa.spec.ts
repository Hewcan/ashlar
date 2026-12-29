import { expect, test } from './fixtures.ts';

test('proposes a branch for cleanup and records the result', async ({ page, board }) => {
  await page.request.patch(`/api/v1/boards/${board}`, { data: { cleanupAfterDays: 0 } });
  const task = await (
    await page.request.post('/api/v1/tasks', {
      data: { board, title: 'Terminada', status: 'Finalizado' },
    })
  ).json();
  await page.request.put(`/api/v1/tasks/${task.key}/branch`, {
    data: { branch: 'feat/terminada', mergeStatus: 'merged' },
  });
  await page.goto(`/b/${board}/ramas`);
  await expect(page.getByText('feat/terminada')).toBeVisible();
  await page.getByRole('button', { name: /Record result/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/local/i).selectOption('deleted');
  await dialog.getByLabel(/remote/i).selectOption('deleted');
  await dialog.locator('button[type=submit]').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: /Record result/ })).toBeHidden();
  await expect(page.getByText('feat/terminada')).toBeVisible();
});

test('shows an offline page and never caches the API', async ({ page, context }) => {
  await page.goto('/');
  const registered = await page.evaluate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return Boolean(await navigator.serviceWorker.getRegistration());
  });
  test.skip(!registered, 'The service worker only exists in production builds');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const lists = await Promise.all(names.map(async (n) => (await caches.open(n)).keys()));
    return lists.flat().map((request) => new URL(request.url).pathname);
  });
  expect(cached.sort()).toEqual(['/favicon.svg', '/offline.html', '/offline.js']);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible();
  await context.setOffline(false);
});
