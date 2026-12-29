// @ts-check
const { defineConfig, devices } = require('@playwright/test');

/**
 * E2E 測試直接對「已啟動」的專案執行（預設 http://localhost:3001），
 * 不在此設定 webServer，請先以 `npm run start` 啟動伺服器。
 */
module.exports = defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  outputDir: 'test-results',
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:3001',
    locale: 'zh-TW',
    timezoneId: 'Asia/Taipei',
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
});
