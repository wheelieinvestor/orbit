import { expect, test, type Page } from '@playwright/test'

const command = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('short phones keep the chain usable without losing multi-leg examples', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/demo')
  await command(page, 'Trade').click()
  await expect(command(page, 'Buy 185 call at ask')).toBeInViewport({ ratio: 1 })
  const visibleRows = () =>
    page.getByRole('button', { name: /^Buy .+ call at ask/ }).evaluateAll(
      (buttons) =>
        buttons.filter((b) => {
          const pane = b.closest('.op-table-wrap')!
          const bounds = pane.getBoundingClientRect()
          const header = pane.querySelector('thead')!.getBoundingClientRect()
          const r = b.getBoundingClientRect()
          return r.height >= 36 && r.top >= header.bottom && r.bottom <= bounds.bottom
        }).length,
    )
  await expect.poll(visibleRows).toBeGreaterThanOrEqual(4)
  await command(page, 'Examples').click()
  const popup = page.getByRole('dialog', { name: /Strategy examples/ })
  const spread = popup.getByRole('button', { name: 'Call spread', exact: true })
  await expect(spread).toBeInViewport({ ratio: 1 })
  await expect(spread).toContainText(/185 call/i)
  await spread.click()
  await expect(popup).toHaveCount(0)
  await expect(page.getByRole('slider', { name: /Inspect underlying price/ })).toBeInViewport()
  await command(page, 'Chain').click()
  await expect(page.locator('.op-table-status')).toContainText('2 contracts')
  await command(page, 'Chart').click()
  await expect(page.locator('.chart-desk .ct-chart').first()).toHaveAttribute('aria-label', /^NVDA /)
})
