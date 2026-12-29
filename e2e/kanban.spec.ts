import { expect, test } from './fixtures.ts';

test('drags a card to another column and keeps it after reloading', async ({ page, board }) => {
  await page.request.post('/api/v1/tasks', {
    data: { board, title: 'Mover esto', status: 'Por hacer' },
  });
  await page.goto(`/b/${board}`);
  const column = (name: string) => page.getByRole('region', { name });
  await expect(column('Por hacer').getByText('Mover esto')).toBeVisible();

  const from = (await column('Por hacer').getByText('Mover esto').boundingBox())!;
  const to = (await column('En curso').boundingBox())!;
  const saved = page.waitForResponse((response) => response.url().endsWith('/move'));
  await page.mouse.move(from.x + 10, from.y + 5);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + 90, { steps: 15 });
  await page.mouse.up();
  expect((await saved).status()).toBe(200);
  await page.reload();
  await expect(column('En curso').getByText('Mover esto')).toBeVisible();
});

test('edits a task from its shareable link', async ({ page, board }) => {
  await page.request.post('/api/v1/tasks', { data: { board, title: 'Detalle' } });
  await page.goto(`/b/${board}?task=${board}-1`);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Priority').selectOption('urgent');
  await dialog.getByLabel('New comment').fill('Un **comentario**');
  await dialog.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(dialog.locator('strong', { hasText: 'comentario' })).toBeVisible();
  await expect
    .poll(async () => (await (await page.request.get(`/api/v1/tasks/${board}-1`)).json()).priority)
    .toBe('urgent');
});

test('never scrolls the page sideways on a small phone', async ({ page, board }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const path of [
    '/',
    `/b/${board}`,
    `/b/${board}/ajustes`,
    `/b/${board}/lista`,
    `/b/${board}/backlog`,
    `/b/${board}/sprint`,
    `/b/${board}/webhooks`,
    '/ajustes',
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBe(0);
  }
});
