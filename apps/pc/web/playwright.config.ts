import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  use: { trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'pnpm dev',
      url: 'http://127.0.0.1:8000',
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: 'node tests/e2e/stub-api.mjs',
      url: 'http://127.0.0.1:7311/__e2e/health',
      reuseExistingServer: true,
      timeout: 30_000,
    },
  ],
})
