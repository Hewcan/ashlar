import { expect, test } from './fixtures.ts';

test('creates an API key, shows it once and revokes it', async ({ page, board }) => {
  await page.goto('/ajustes');
  await page.getByRole('button', { name: 'Nueva API key' }).click();
  await page.getByLabel('Nombre', { exact: true }).fill(`Clave ${board}`);
  await page.getByLabel(`Prueba ${board}`).selectOption('write');
  await page.getByRole('button', { name: 'Crear API key' }).click();
  await expect(page.getByLabel('API key', { exact: true })).toHaveValue(/^ash_/);
  await page.getByRole('button', { name: 'Cerrar' }).click();
  const item = page.getByRole('listitem').filter({ hasText: `Clave ${board}` });
  await expect(item).toContainText(`${board}: Escritura`);
  await item.getByRole('button', { name: 'Revocar' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Revocar' }).click();
  await expect(item).toContainText('Revocada');
});

test('serves the API documentation without console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto('/docs/');
  await expect(page.getByRole('heading', { name: 'Ashlar API' })).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});
