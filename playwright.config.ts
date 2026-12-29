import { defineConfig } from '@playwright/test';

// Runs against a live instance (development servers by default). Each spec creates its own board.
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: true,
  workers: 4,
  reporter: 'line',
  use: {
    baseURL: process.env.E2E_URL ?? 'http://localhost:5173',
    locale: 'es-ES',
    timezoneId: 'Atlantic/Canary',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: 'auth.setup.ts' },
    {
      name: 'e2e',
      testIgnore: 'language.spec.ts',
      dependencies: ['setup'],
      use: { storageState: 'test-results/session.json' },
    },
    // Changes the language of the instance, which the other specs read in English.
    {
      name: 'language',
      testMatch: 'language.spec.ts',
      dependencies: ['e2e'],
      use: { storageState: 'test-results/session.json' },
    },
  ],
});
