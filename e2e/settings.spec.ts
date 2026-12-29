import { expect, test } from './fixtures.ts';

test('creates an API key, shows it once and revokes it', async ({ page, board }) => {
  await page.goto('/ajustes');
  await page.getByRole('button', { name: 'New API key' }).click();
  await page.getByLabel('Name', { exact: true }).fill(`Clave ${board}`);
  await page.getByLabel(`Prueba ${board}`).selectOption('write');
  await page.getByRole('button', { name: 'Create API key' }).click();
  await expect(page.getByLabel('API key', { exact: true })).toHaveValue(/^ash_/);
  await page.getByRole('button', { name: 'Close' }).click();
  const item = page.getByRole('listitem').filter({ hasText: `Clave ${board}` });
  await expect(item).toContainText(`${board}: Write`);
  await item.getByRole('button', { name: 'Revoke' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Revoke' }).click();
  await expect(item).toContainText('Revoked');
});

test('serves the API documentation without console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto('/docs/');
  await expect(page.getByRole('heading', { name: 'Ashlar API' })).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});
