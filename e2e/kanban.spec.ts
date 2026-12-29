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

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 664 },
]) {
  test(`scrolls each column and not the page at ${viewport.width}px`, async ({ page, board }) => {
    await page.setViewportSize(viewport);
    for (let i = 1; i <= 15; i++) {
      await page.request.post('/api/v1/tasks', {
        data: { board, title: `Tarea ${i}.`, status: 'Por hacer' },
      });
    }
    await page.goto(`/b/${board}`);
    const column = page.getByRole('region', { name: 'Por hacer' });
    const cards = column.getByRole('listitem');
    await expect(cards).toHaveCount(15);
    await column.scrollIntoViewIfNeeded();
    const overflow = () =>
      page.evaluate(() =>
        [document.documentElement, document.querySelector('main')!].map(
          (element) => element.scrollHeight - element.clientHeight,
        ),
      );
    expect(await overflow()).toEqual([0, 0]);
    const heading = column.getByRole('heading');
    const create = column.getByRole('textbox');
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(create).toBeInViewport({ ratio: 1 });
    await expect(cards.last()).not.toBeInViewport();

    // Holding a card at the lower edge scrolls the column down to its last card.
    const first = cards.first();
    const title = (await first.getByText(/^Tarea \d+\.$/).textContent())!;
    const from = (await first.boundingBox())!;
    const edge = (await create.boundingBox())!;
    const x = from.x + from.width / 2;
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, edge.y - 20, { steps: 15 });
    await expect(cards.last()).toBeInViewport({ ratio: 0.9 });
    const saved = page.waitForResponse((response) => response.url().endsWith('/move'));
    await page.mouse.up();
    expect((await saved).status()).toBe(200);
    await expect(cards.first()).not.toContainText(title);
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(create).toBeInViewport({ ratio: 1 });
    expect(await overflow()).toEqual([0, 0]);
  });
}

test('scrolls sideways between columns that scroll on their own', async ({ page, board }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  for (const status of ['Por hacer', 'En curso']) {
    for (let i = 1; i <= 10; i++) {
      await page.request.post('/api/v1/tasks', { data: { board, title: `Tarea ${i}`, status } });
    }
  }
  await page.goto(`/b/${board}`);
  const todo = page.getByRole('region', { name: 'Por hacer' });
  const doing = page.getByRole('region', { name: 'En curso' });
  await expect(doing.getByRole('listitem')).toHaveCount(10);

  const last = page.getByRole('region').last();
  await expect(last).not.toBeInViewport();
  await page.getByRole('region').first().hover();
  await page.mouse.wheel(3000, 0);
  await expect(last).toBeInViewport({ ratio: 0.9 });

  await todo.getByRole('listitem').first().hover();
  await page.mouse.wheel(0, 3000);
  await expect(todo.getByRole('listitem').last()).toBeInViewport({ ratio: 0.9 });
  await doing.scrollIntoViewIfNeeded();
  await expect(doing.getByRole('listitem').first()).toBeInViewport({ ratio: 0.9 });
  await expect(doing.getByRole('listitem').last()).not.toBeInViewport();

  // The other pages still scroll the document.
  await page.goto(`/b/${board}/backlog`);
  await expect(page.getByRole('button', { name: 'Tarea 10' }).first()).toBeAttached();
  const pageOverflow = await page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );
  expect(pageOverflow).toBeGreaterThan(0);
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

test('keeps board filters in the URL and applies them to new tasks', async ({ page, board }) => {
  await page.request.post('/api/v1/tasks', { data: { board, title: 'Roja', labels: ['Rojo'] } });
  await page.request.post('/api/v1/tasks', { data: { board, title: 'Verde' } });
  await page.goto(`/b/${board}`);
  await expect(page.getByText('Verde')).toBeVisible();
  await page.getByLabel('Filter by label').selectOption('Rojo');
  await expect(page.getByText('Verde')).toBeHidden();
  await page.reload();
  await expect(page.getByText('Roja')).toBeVisible();
  await expect(page.getByText('Verde')).toBeHidden();
  const title = page.getByRole('textbox', { name: 'New task in Por hacer' });
  await title.fill('Heredada');
  await title.press('Enter');
  await expect(page.getByRole('button', { name: 'Heredada' })).toBeVisible();

  await page.getByRole('searchbox').fill('roja');
  await expect(page.getByRole('button', { name: 'Heredada' })).toBeHidden();
  // Hiding a task that was already created is not worth a notice.
  await expect(page.getByText(/the filters hide it/)).toBeHidden();
  await title.fill('Escondida');
  await title.press('Enter');
  await expect(page.getByText(`${board}-4 has been created, but the filters`)).toBeVisible();
});

test('moves a task with the keyboard only after confirming', async ({ page, board }) => {
  await page.request.post('/api/v1/tasks', {
    data: { board, title: 'Mover esto', status: 'Por hacer' },
  });
  let moves = 0;
  page.on('request', (request) => request.url().endsWith('/move') && moves++);
  await page.goto(`/b/${board}`);
  const name = `Move ${board}-1 to…`;
  await page.getByRole('button', { name }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const option = page.getByRole('dialog', { name }).getByRole('button', { name: 'En curso' });
  await option.focus();
  expect(moves).toBe(0);
  const saved = page.waitForResponse((response) => response.url().endsWith('/move'));
  await page.keyboard.press('Enter');
  expect((await saved).status()).toBe(200);
  await expect(
    page.getByRole('region', { name: 'En curso' }).getByText('Mover esto'),
  ).toBeVisible();
  expect(moves).toBe(1);
});

test('shows a page of its own for unknown addresses', async ({ page }) => {
  await page.goto('/no/existe');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to the boards' }).click();
  await expect(page.getByRole('heading', { name: 'Boards' })).toBeVisible();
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
