import { expect, test } from './fixtures.ts';

// The language belongs to the whole instance: this file runs alone, after the others.
test.afterEach(async ({ page }) => {
  const restored = await page.request.put('/api/v1/auth/language', { data: { language: 'en' } });
  expect(restored.ok()).toBe(true);
});

test('changes the language at once and keeps it on every device', async ({
  page,
  board,
  browser,
}) => {
  await page.goto('/ajustes');
  await page.getByLabel('Interface language').selectOption('de');
  await expect(page.getByRole('heading', { name: 'Allgemeine Einstellungen' })).toBeVisible();
  await expect(page.getByLabel('Sprache der Oberfläche')).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await page.reload();
  await expect(page.getByLabel('Sprache der Oberfläche')).toHaveValue('de');

  // Same session without anything stored in the browser.
  const { cookies } = await page.context().storageState();
  const other = await browser.newContext({ storageState: { cookies, origins: [] } });
  const otherPage = await other.newPage();
  await otherPage.goto('/');
  await expect(otherPage.getByRole('button', { name: 'Abmelden' })).toBeVisible();
  await other.close();

  // German has the longest texts.
  await page.setViewportSize({ width: 360, height: 740 });
  for (const path of [
    '/',
    `/b/${board}`,
    `/b/${board}/ajustes`,
    `/b/${board}/lista`,
    `/b/${board}/backlog`,
    `/b/${board}/sprint`,
    `/b/${board}/ramas`,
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
