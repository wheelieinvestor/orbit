import { test, expect, type Page } from '@playwright/test'
const choose = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()

test('Classic desktop has three linked intervals, switchable colors and saved quote columns', async ({
  page,
}) => {
  await page.goto('/')
  await choose(page, 'Workspaces')
  await choose(page, 'Classic desktop')
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'classic')
  await expect(page.locator('.ct-chart-tools strong')).toHaveText(['NVDA', 'NVDA', 'NVDA'])
  await expect(page.locator('.ct-chart-intervals [aria-pressed=true]')).toHaveText(['1m', '5m', '1d'])
  await choose(page, 'Watchlist settings')
  await choose(page, 'Customize columns')
  await choose(page, 'Bid + Ask')
  await choose(page, 'Swap columns')
  await choose(page, 'Apply columns')
  const selected = page.locator('.current-row')
  await expect(selected.locator('[data-field]')).toHaveText(['184.73', '184.71'])
  await page.locator('[data-symbol=AAPL].ticker-row').click()
  await expect(page.locator('.ct-chart-tools strong')).toHaveText(['AAPL', 'AAPL', 'AAPL'])
  await page.reload()
  await expect(page.locator('.watch-cols button')).toHaveText(['Symbol', 'Ask', 'Bid'])
  await expect(page.locator('.ct-chart-tools strong')).toHaveCount(3)
  await expect(page.locator('.ld-ladder')).toBeVisible()
  await choose(page, 'Workspace settings')
  await page.getByRole('checkbox', { name: 'Classic desktop colors' }).uncheck()
  await page.keyboard.press('Escape')
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'current')
  await expect(page.locator('.ct-chart-tools strong')).toHaveText(['AAPL', 'AAPL', 'AAPL'])
})

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [820, 760],
  [1024, 768],
  [1280, 720],
  [1680, 1050],
]) {
  test('panels and primary tools stay reachable at ' + width + ' × ' + height, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.name))
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await expect(page.locator('.ct-chart canvas').first()).toBeVisible()
    if (width < 940) await choose(page, 'Show watchlist')
    await page.locator('.ticker-row[data-symbol=TSLA]').click()
    await expect(page.locator('.symbol-lookup')).toHaveText('TSLA')
    if (width < 1124) await choose(page, 'Show order entry')
    await expect(page.locator('.review-order')).toContainText('TSLA')
    await choose(page, 'Hide order entry')
    for (const tab of ['Charts', 'Scan', 'MarketWatch', 'Options', 'Monitor']) {
      await choose(page, tab)
      await expect(page.locator('nav button[aria-current]')).toHaveText(tab)
      await expect(page.locator('.view-body > *').first()).toBeVisible()
      const overflow = await page.evaluate(() =>
        [
          ...document.querySelectorAll(
            '.workarea,.main-view,.symbol-bar,.topbar,.chart-desk,.op-workspace,.monitor,.watch-pane,.lower-panel',
          ),
        ]
          .filter((n) => n.scrollWidth - n.clientWidth > 2)
          .map((e) => e.className),
      )
      expect(overflow, tab + ' should not widen the shell').toEqual([])
    }
    expect(errors).toEqual([])
  })
}
