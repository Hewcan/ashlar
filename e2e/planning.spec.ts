import { expect, test } from './fixtures.ts';

test('drags a task from the backlog to the active sprint', async ({ page, board }) => {
  await page.request.post('/api/v1/tasks', { data: { board, title: 'Planificar esto' } });
  await page.goto(`/b/${board}/backlog`);
  const section = (name: RegExp) => page.getByRole('region', { name });
  const card = section(/^Backlog/).getByText('Planificar esto');
  await expect(card).toBeVisible();
  const from = (await card.boundingBox())!;
  const to = (await section(/^Sprint activo/).boundingBox())!;
  const saved = page.waitForResponse((response) => response.url().endsWith('/move'));
  await page.mouse.move(from.x + 10, from.y + 5);
  await page.mouse.down();
  await page.mouse.move(to.x + 200, to.y + to.height / 2, { steps: 15 });
  await page.mouse.up();
  expect((await saved).status()).toBe(200);
  await page.reload();
  await expect(section(/^Sprint activo/).getByText('Planificar esto')).toBeVisible();
  await page.goto(`/b/${board}/sprint`);
  await expect(page.getByText('Planificar esto')).toBeVisible();
});

test('keeps list filters in the URL', async ({ page, board }) => {
  await page.request.post('/api/v1/tasks', { data: { board, title: 'Roja', priority: 'urgent' } });
  await page.request.post('/api/v1/tasks', { data: { board, title: 'Verde', priority: 'low' } });
  await page.goto(`/b/${board}/lista`);
  await expect(page.getByText('Verde')).toBeVisible();
  await page.getByRole('searchbox').fill('roja');
  await expect(page.getByText('Verde')).toBeHidden();
  await expect(page).toHaveURL(/roja/);
  await page.reload();
  await expect(page.getByText('Roja')).toBeVisible();
  await expect(page.getByText('Verde')).toBeHidden();
});

test('creates a webhook, sends a test and shows the delivery', async ({ page, board }) => {
  const { allowedHosts } = await (await page.request.get('/api/v1/webhook-config')).json();
  test.skip(allowedHosts.length === 0, 'No allowed hosts in this environment');
  await page.goto(`/b/${board}/webhooks`);
  await page.getByRole('button', { name: 'Nuevo webhook' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nombre').fill('Prueba');
  await dialog.getByLabel('URL').fill(`http://${allowedHosts[0]}/hook`);
  await dialog.locator('button[type=submit]').click();
  await expect(page.getByText(/solo se muestra/i)).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: /Enviar prueba/ }).click();
  // The target is not a real receiver: what matters is that the attempt is recorded.
  await expect
    .poll(
      async () => {
        const list = await (await page.request.get(`/api/v1/boards/${board}/deliveries`)).json();
        return list[0]?.attempts ?? 0;
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);
});
