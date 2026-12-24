import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  use: { trace: 'retain-on-failure' },
  webServer: {
    // `max dev` 不吃 `--port`（实测被忽略并顺延到 8001），端口只能由 PORT 注入
    command: 'pnpm exec max dev',
    url: 'http://127.0.0.1:8123',
    reuseExistingServer: true,
    timeout: 120_000,
    env: { PORT: '8123' },
  },
})
