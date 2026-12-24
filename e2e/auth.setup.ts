import { expect, test } from '@playwright/test';

test('log in', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Usuario').fill('admin');
  await page.getByLabel('Contraseña').fill(process.env.E2E_PASSWORD ?? 'ashlar-dev-password');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('button', { name: 'Salir' })).toBeVisible();
  await page.context().storageState({ path: 'test-results/session.json' });
});
