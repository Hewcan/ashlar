import { expect, test } from './fixtures.ts';

test.use({ viewport: { width: 375, height: 700 } });

test('searches every board', async ({ page, board }) => {
  await page.request.post('/api/v1/tasks', { data: { board, title: `Aguja ${board}` } });
  await page.request.post('/api/v1/tasks', { data: { board, title: `Paja ${board}` } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('link', { name: 'Search', exact: true }).click();
  await page.getByRole('searchbox').fill(`aguja ${board}`);
  await expect(page.getByText(`Aguja ${board}`)).toBeVisible();
  await expect(page.getByText(`Paja ${board}`)).toBeHidden();
  await page.reload();
  await page.getByRole('button', { name: `Aguja ${board}` }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('searchbox')).toHaveValue(`aguja ${board}`);
});

test('shows the tasks to review and blocked together', async ({ page, board }) => {
  const { statuses } = await (await page.request.get(`/api/v1/boards/${board}`)).json();
  for (const category of ['review', 'blocked', 'todo']) {
    const status = statuses.find((item: { category: string }) => item.category === category).id;
    const created = await page.request.post('/api/v1/tasks', {
      data: { board, title: `${category} ${board}`, status },
    });
    expect(created.status()).toBe(201);
  }
  await page.goto('/pendientes');
  const section = (name: string) => page.getByRole('region', { name });
  await expect(section('Review').getByText(`review ${board}`)).toBeVisible();
  await expect(section('Blocked').getByText(`blocked ${board}`)).toBeVisible();
  await expect(page.getByText(`todo ${board}`)).toBeHidden();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);

  // Solving a task from here takes it out of the view.
  await page.getByRole('button', { name: `blocked ${board}` }).click();
  await page
    .getByRole('dialog')
    .getByLabel(/^Status/)
    .selectOption({ index: 0 });
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(section('Blocked').getByText(`blocked ${board}`)).toBeHidden();
});
