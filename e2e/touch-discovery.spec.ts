import { expect, test } from '@playwright/test'

test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } })

test('touch menus remain usable across a tablet rotation and a change of tools', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.goto('/demo')
  const tab = (name: string) => page.getByRole('button', { name, exact: true }).tap()
  const choose = async (name: string, value: string) => {
    const field = page.getByRole('combobox', { name, exact: true })
    await expect(field).toBeInViewport({ ratio: 0.99 })
    const reached = await field.evaluate((el) => {
      const box = el.getBoundingClientRect()
      return (
        Math.min(box.width, box.height) >= 24 &&
        [box.top + 2, box.bottom - 2].every((y) =>
          el.contains(document.elementFromPoint(box.left + box.width / 2, y)),
        )
      )
    })
    expect(reached, name).toBe(true)
    await field.selectOption(value)
    await expect(field).toHaveValue(value)
  }
  await tab('MarketWatch')
  await tab('Quotes')
  await choose('Symbol universe', 'Semiconductors')
  await page.setViewportSize({ width: 1024, height: 768 })
  await choose('Symbol universe', 'Leaders')
  await tab('Tools')
  await choose('Strategy interval', '5m')
  await choose('Chart range', '2500')
})

test('phone scan keeps row actions visible when filtering and scrolling across quotes', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Scan', exact: true }).tap()
  const filters = page.getByRole('button', { name: /^Filters/ })
  await expect(filters).toHaveAttribute('aria-expanded', 'false')
  await filters.tap()
  const min = page.getByLabel('Min Price ($)')
  await min.fill('100')
  const search = page.getByLabel('Find symbol or name')
  await search.fill('AAPL')
  await search.press('Enter')
  await expect(search).not.toBeFocused()
  await filters.tap()
  const options = page.getByRole('button', { name: 'Open AAPL options' })
  await expect(options).toBeInViewport({ ratio: 0.99 })
  const table = page.locator('.dc-table')
  await table.evaluate((el) => (el.scrollLeft = el.scrollWidth))
  await expect(page.getByRole('button', { name: 'Trade time' })).toBeInViewport({ ratio: 0.99 })
  await expect(table.locator('td').first()).toBeInViewport({ ratio: 0.99 })
  await options.tap()
  await expect(page.locator('nav [aria-current]')).toHaveText('Options')
  await expect(page.locator('.symbol-lookup')).toHaveText('AAPL')
})

test('heat map keeps the tapped symbol and chart action in short landscape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'MarketWatch' }).tap()
  await page.getByRole('button', { name: /^ADBE ·/ }).tap()
  await page.setViewportSize({ width: 568, height: 320 })
  const open = page.getByRole('button', { name: 'Open ADBE chart' })
  await expect(open).toBeInViewport({ ratio: 0.99 })
  await open.tap()
  await expect(page.locator('nav [aria-current]')).toHaveText('Charts')
  await expect(page.locator('.symbol-lookup')).toHaveText('ADBE')
})
