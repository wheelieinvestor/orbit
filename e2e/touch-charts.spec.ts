import { expect, test } from '@playwright/test'

test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Workspaces', exact: true }).tap()
  await page.getByRole('button', { name: 'Classic desktop', exact: true }).tap()
  await expect(page.locator('.ct-chart')).toHaveCount(3)
})

test('a long press inspects one candle and releases the next swipe to the chart stack', async ({
  page,
}) => {
  const chart = page.locator('.ct-chart').first()
  const stamp = chart.locator('time')
  await expect(stamp).toHaveAttribute('datetime', /T/)
  const latest = (await stamp.getAttribute('datetime'))!
  const box = (await chart.locator('.ct-chart-stage').boundingBox())!
  const x = Math.round(box.x + box.width * 0.45)
  const y = Math.round(box.y + box.height * 0.65)
  // Playwright's touchscreen supports taps only. Send a held pointer and drag through Chromium.
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', dy = 0) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y: y - dy }],
    })
  await touch('touchStart')
  await expect(stamp).not.toHaveAttribute('datetime', latest)
  await touch('touchEnd')
  await expect(stamp).toHaveAttribute('datetime', latest)
  await touch('touchStart')
  for (let dy = 10; dy <= 70; dy += 10) await touch('touchMove', dy)
  await touch('touchEnd')
  await expect
    .poll(() => page.locator('.plot-grid').evaluate((grid) => grid.scrollTop))
    .toBeGreaterThan(10)
})

test('touch controls keep the selected chart, session and study through rotation', async ({ page }) => {
  const first = page.locator('.ct-chart').first()
  const tap = (name: string) => page.getByRole('button', { name, exact: true }).first().tap()
  await tap('Chart 1 link group')
  await page.locator('.flyout button').filter({ hasText: 'SPY' }).tap()
  await expect(first.locator('strong')).toHaveText('SPY')
  await tap('Chart interval · 1 minute')
  await tap('15 minutes')
  await tap('Chart interval · 15 minutes')
  await tap('Extended hours')
  await expect(first.locator('.ct-chart-interval')).toContainText('EXT')
  await tap('Studies')
  await page.getByRole('checkbox', { name: 'Simple MA' }).tap()
  await tap('Done')
  await expect(first.locator('.ct-chart-legend')).toContainText('SMA')
  await tap('Expand chart')
  await expect(page.locator('.ct-chart')).toHaveCount(1)
  await page.setViewportSize({ width: 844, height: 390 })
  await expect(first.locator('.ct-chart-session')).toBeVisible()
  await expect(first.locator('.ct-chart-session')).toHaveText('EXT')
  await expect(first.locator('.ct-chart-legend')).toContainText('SMA')
  await tap('Restore chart')
  await expect(page.locator('.ct-chart-tools strong')).toHaveText(['SPY', 'NVDA', 'NVDA'])
})
