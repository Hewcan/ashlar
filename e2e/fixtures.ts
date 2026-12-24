import { test as base, expect } from '@playwright/test';

export { expect };

/** A disposable board with its own random key. */
export const test = base.extend<{ board: string }>({
  board: async ({ page }, use) => {
    const key = `E${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const created = await page.request.post('/api/v1/boards', {
      data: { key, name: `Prueba ${key}` },
    });
    expect(created.status()).toBe(201);
    await use(key);
    await page.request.patch(`/api/v1/boards/${key}`, { data: { archived: true } });
    await page.request.delete(`/api/v1/boards/${key}`);
  },
});
