import { defineConfig } from '@playwright/test'

// Never inherit the workstation feed for browser tests. Refuse a port owned by another process.
const baseURL = 'http://127.0.0.1:4968'
export default defineConfig({
  testDir: './e2e',
  workers: 2,
  retries: 0,
  reporter: 'list',
  forbidOnly: !!process.env.CI,
  timeout: 25000,
  expect: { timeout: 6000 },
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    browserName: 'chromium',
    channel: process.env.CURRENT_TEST_BROWSER || undefined,
    timezoneId: 'America/Denver',
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm start',
    env: { ORBIT_PORT: '4968' },
    url: baseURL,
    reuseExistingServer: false,
    timeout: 20000,
  },
})
