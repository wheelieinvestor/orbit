import { expect, test, type Locator, type Page } from '@playwright/test'

test.use({ hasTouch: true, isMobile: true, viewport: { width: 768, height: 1024 } })

const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })

// A center tap misses bugs where adjacent prices compete at the edges.
async function tapEdge(control: Locator, edge: 'top' | 'bottom', height: number) {
  await expect(control).toBeEnabled()
  await control.scrollIntoViewIfNeeded()
  const box = (await control.boundingBox())!
  expect(box.height).toBeGreaterThanOrEqual(height)
  expect(box.width).toBeGreaterThanOrEqual(24)
  await control.tap({
    position: { x: Math.floor(box.width / 2), y: edge === 'top' ? 2 : Math.floor(box.height) - 3 },
  })
}

test('docked watchlist taps sort one column, change the benchmark and leave the chart symbol alone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/demo')
  const watch = page.getByRole('complementary', { name: 'Watchlist' })
  const last = watch.getByTitle('Sort by Last', { exact: true })
  const before = await last.getAttribute('aria-description')
  await tapEdge(last, 'bottom', 28)
  await expect(last).toHaveAttribute(
    'aria-description',
    before === 'Sorted descending' ? 'Sorted ascending' : 'Sorted descending',
  )
  await page.setViewportSize({ width: 1366, height: 768 })
  const pin = button(page, 'Pinned benchmark')
  await tapEdge(pin, 'top', 28)
  await button(page.locator('.flyout'), 'QQQ').tap()
  await expect(pin).toHaveText('QQQ')
  await expect(page.locator('.symbol-lookup')).toHaveText('NVDA')
  await tapEdge(button(page, 'Choose watchlist'), 'bottom', 28)
  await expect(page.locator('.flyout')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.flyout')).toHaveCount(0)
})

test('wide tablet replay starts at the touched fill and hides the later exit', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/demo')
  await button(page, 'Tools').tap()
  const fills = page.getByRole('table', { name: 'Simulated fills' })
  const closed = fills
    .locator('tbody tr')
    .filter({ has: page.getByTitle('Replay from exit') })
    .first()
  const start = closed.getByTitle('Replay from entry')
  const exit = closed.getByTitle('Replay from exit')
  const entryDate = await start.innerText()
  const exitDate = await exit.innerText()
  await tapEdge(exit, 'bottom', 30)
  const replay = page.getByLabel('Replay bar', { exact: true })
  const later = Number(await replay.inputValue())
  const current = fills.locator('tbody tr').first()
  await expect(current.getByTitle('Replay from exit')).toHaveText(exitDate)
  await tapEdge(current.getByTitle('Replay from entry'), 'top', 30)
  await expect(current.getByTitle('Replay from entry')).toHaveText(entryDate)
  await expect(current).toContainText('Open')
  expect(Number(await replay.inputValue())).toBeLessThan(later)
  await button(page, 'End replay').tap()
  await expect(exit).toHaveText(exitDate)
})

test('tablet option taps keep the intended side and strike across adjacent rows', async ({ page }) => {
  await page.goto('/demo')
  await button(page, 'Options').tap()
  const chain = page.getByRole('table', { name: 'Options chain' })
  const buy = button(chain, 'Buy 185 call at ask')
  const sell = button(chain, 'Sell 187.5 call at bid')
  await tapEdge(buy, 'bottom', 32)
  await expect(buy).toHaveAttribute('aria-pressed', 'true')
  await tapEdge(sell, 'top', 32)
  await expect(sell).toHaveAttribute('aria-pressed', 'true')
  const risk = page.getByRole('region', { name: 'Simulated options risk' })
  await expect(risk).toContainText('NVDA · 2026-12-18 · 2 legs')
  await expect(risk.locator('dl').filter({ hasText: 'Breakeven at expiry' }).locator('dd')).toHaveText([
    '$86',
    '$164',
    '$86',
    '$185.86',
  ])
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(buy).toHaveAttribute('aria-pressed', 'true')
  await expect(sell).toHaveAttribute('aria-pressed', 'true')
  expect((await buy.boundingBox())!.height).toBeGreaterThanOrEqual(36)
})

test('tablet ladder density changes preserve exact tapped prices and stage only paper drafts', async ({
  page,
}) => {
  await page.goto('/demo')
  await button(page, 'Workspaces').tap()
  await button(page, 'Active Trader').tap()
  const ticket = page.getByRole('complementary', { name: 'Paper order ticket' })
  const ladder = ticket.getByRole('region', { name: 'NVDA price ladder' })
  const bid = button(ladder, 'Stage paper buy NVDA at 184.71 · Bid size 1199')
  const ask = button(ladder, 'Stage paper sell NVDA at 184.73 · Ask size 645')
  const limit = ticket.getByLabel('Limit price')
  await tapEdge(bid, 'top', 28)
  await expect(limit).toHaveValue('184.71')
  await expect(button(ticket, 'Buy')).toHaveAttribute('aria-pressed', 'true')
  for (const mode of ['compact', 'large']) {
    await button(ticket, 'Price ladder').tap()
    await button(page, 'Ladder columns').tap()
    await page.getByRole('combobox', { name: 'Row height', exact: true }).selectOption(mode)
    await button(page, 'Apply columns').tap()
    await tapEdge(ask, 'bottom', mode === 'compact' ? 24 : 32)
    await expect(limit).toHaveValue('184.73')
    await expect(button(ticket, 'Sell')).toHaveAttribute('aria-pressed', 'true')
    await button(ticket, 'Price ladder').tap()
    await tapEdge(bid, 'top', mode === 'compact' ? 24 : 32)
    await expect(limit).toHaveValue('184.71')
  }
  await expect(button(ticket, '0 working')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.setViewportSize({ width: 1366, height: 768 })
  await expect(limit).toHaveValue('184.71')
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, 'Workspaces').tap()
  await button(page, 'Active Trader').tap()
  await expect(bid).toBeInViewport()
  await button(ticket, 'Hide order entry').tap()
  await button(page, 'Workspaces').tap()
  await button(page, 'Classic desktop').tap()
  await expect(button(page, 'Show order entry')).toBeVisible()
  await expect(ladder).toHaveCount(0)
})

test('Index Watch taps the selected range after rotation without changing tickers', async ({ page }) => {
  await page.goto('/demo')
  await button(page, 'MarketWatch').tap()
  await button(page, 'Index Watch').tap()
  await page.getByLabel('Index Watch metric').selectOption('range')
  await page.getByLabel('Filter displayed symbols').fill('AMD')
  await page.setViewportSize({ width: 320, height: 568 })
  await tapEdge(button(page, 'Open AMD chart'), 'bottom', 32)
  await expect(page.getByRole('region', { name: 'AMD 1m chart' })).toBeVisible()
})
