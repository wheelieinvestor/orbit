import { test, expect, type Page } from '@playwright/test'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
async function jump(page: Page, label: string) {
  await page.keyboard.press('Alt+k')
  const input = page.getByRole('searchbox', { name: 'Search tools and workspaces' })
  await input.fill(label)
  await input.press('Enter')
}
test('keyboard stays within each floating panel and returns to the corresponding trigger', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 562 })
  await page.goto('/demo')
  for (const name of ['order entry', 'watchlist']) {
    const opener = button(page, 'Show ' + name)
    await opener.press('Enter')
    const close = button(page, 'Hide ' + name)
    await expect(close).toBeFocused()
    for (const key of ['Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Tab', 'Tab']) {
      await page.keyboard.press(key)
      await expect(page.locator('.floating :focus')).toHaveCount(1)
    }
    await page.keyboard.press('Escape')
    await expect(opener).toBeFocused()
  }
})
test('short phones show paper review, first order, summary details and filters', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/demo')
  await button(page, 'Show order entry').click()
  await button(page, 'Ticket').click()
  const review = button(page, 'Review paper buy · NVDA')
  await expect(review).toBeInViewport({ ratio: 0.95 })
  await review.click()
  await button(page, 'Confirm paper buy').click()
  await button(page, 'Hide order entry').click()
  await button(page, 'Monitor').click()
  await expect(page.locator('.monitor .ledger tbody tr').first()).toBeInViewport()
  await page.locator('.monitor .ledger-tabs button').last().click()
  await expect(page.locator('.monitor .ledger tbody tr').first()).toBeInViewport()
  await button(page, 'Filters').click()
  await expect(page.getByLabel('Paper order status')).toBeVisible()
  await button(page, 'Paper equity').click()
  await expect(page.getByText('Available cash', { exact: true })).toBeVisible()
})
test('Overview opens orders and Positions resets the currently visible ledger', async ({ page }) => {
  await page.goto('/demo')
  await button(page, 'Open overview').click()
  await page.getByRole('button', { name: /working · Open Monitor/ }).click()
  const picked = page.locator('.monitor .ledger-tabs [aria-pressed=true]')
  await expect(picked).toContainText('Orders')
  await jump(page, 'Positions')
  await expect(picked).toContainText('Positions')
  await jump(page, 'Paper orders')
  await expect(picked).toContainText('Orders')
})
test('new destination determines whether to show a drawer or dock the ticket', async ({ page }) => {
  for (const width of [980, 1040, 1100]) {
    await page.setViewportSize({ width, height: 850 })
    await page.goto('/demo')
    await expect(button(page, 'Workspaces')).toBeVisible()
    await jump(page, 'Fundamentals')
    await expect(button(page, 'Fundamentals')).toHaveAttribute('aria-pressed', 'true')
    await jump(page, 'Quick Trade')
    await expect(page.locator('.ticket .review-order')).toBeVisible()
  }
})
test('a specific chart link leaves a pinned wall and preserves the original chart pin', async ({
  page,
}) => {
  await page.goto('/demo')
  await button(page, 'Pin NVDA').first().click()
  await jump(page, 'Chart grid')
  await expect(button(page, 'Chart grid setup')).toBeVisible()
  await jump(page, 'Index Watch')
  await button(page, 'Open SOXL chart').click()
  await expect(page.locator('.cw')).toHaveCount(0)
  await expect(page.locator('.chart-desk .ct-chart').first()).toHaveAttribute('aria-label', /^SOXL /)
  await button(page, 'Restore NVDA').click()
  await expect(page.locator('.chart-desk .ct-chart').first()).toHaveAttribute('aria-label', /^NVDA /)
})
test('a reviewed option scan opens the matched expiry while preserving other dates', async ({
  page,
}) => {
  await page.goto('/demo')
  await button(page, 'Options').click()
  const date = page.getByLabel('Expiration', { exact: true })
  await date.selectOption('2026-12-24')
  await button(page, 'Buy 185 put at ask').click()
  await jump(page, 'Option Hacker')
  await page.getByLabel('Scan universe').selectOption('symbol')
  await button(page, 'Run scan').click()
  await page
    .getByRole('button', { name: /^Review NVDA / })
    .first()
    .click()
  await button(page, 'Open chain').click()
  await expect(date).toHaveValue('2026-12-18')
  await expect(page.locator('.op-leg:not(.op-leg-labels)')).toHaveCount(0)
  await date.selectOption('2026-12-24')
  await expect(page.locator('.op-leg:not(.op-leg-labels)')).toHaveCount(1)
})
