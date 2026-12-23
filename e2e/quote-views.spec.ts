import { expect, test, type Page } from '@playwright/test'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true })
const quotes = async (page: Page) => {
  await page.goto('/demo')
  await button(page, 'MarketWatch').click()
  await button(page, 'Quotes').click()
  await expect(page.getByRole('region', { name: 'Quotes', exact: true })).toBeVisible()
}
const fits = async (page: Page, selector: string) =>
  expect(
    await page.locator(selector).evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
test('a named quote set moves from Quotes to the sidebar and survives a demo reload', async ({
  page,
}) => {
  await quotes(page)
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET') writes.push(r.method())
  })
  const table = page.getByRole('table', { name: 'MarketWatch quotes' })
  await expect(table.locator('tbody tr')).not.toHaveCount(0)
  await button(page, 'Columns').click()
  await field(page, 'Column set').selectOption('Day range')
  await expect(field(page, 'Column set name')).toHaveValue('Day range')
  await expect(button(page, 'Save as')).toBeDisabled()
  await expect(page.getByText('Choose an unused name.')).toHaveCount(0)
  await button(page, 'Move Position in range (%) up').click()
  await button(page, 'Remove Low ($)').click()
  await field(page, 'Find a quote column').fill('imbalance')
  await button(page, 'Add Size imbalance (%)').click()
  await field(page, 'Column set name').fill('Highs and lows')
  await button(page, 'Save as').click()
  await expect(field(page, 'Column set')).toHaveValue('Highs and lows')
  await field(page, 'Column set name').fill('Day levels')
  await button(page, 'Rename').click()
  await expect(field(page, 'Column set')).toHaveValue('Day levels')
  await expect(field(page, 'Column set name')).toHaveValue('Day levels')
  await button(page, 'Apply columns').click()
  await expect(
    table.locator('tbody tr').first().locator('td').nth(1).locator('[data-field]'),
  ).toHaveAttribute('data-field', 'location')
  await expect(table.locator('tbody tr').first().locator('[data-field=low]')).toHaveCount(0)
  await table.getByRole('button', { name: /^Pos %/ }).click()
  await expect(table.getByRole('columnheader', { name: /^Pos %/ })).toHaveAttribute(
    'aria-sort',
    'ascending',
  )
  await button(page, 'Watchlist settings').click()
  await button(page, 'Customize columns').click()
  await field(page, 'Column set').selectOption('Day levels')
  await expect(button(page, 'Update set')).toBeDisabled()
  await button(page, 'Apply columns').click()
  await expect(page.locator('.watch-cols button')).toHaveText(['Symbol', 'Pos %', 'Last'])
  await button(page, 'Watchlist settings').click()
  await button(page, 'View as cards').click()
  await expect(page.locator('.current-row .watch-company')).toBeVisible()
  await page.reload()
  await expect(page.locator('.watch-cols button')).toHaveText(['Symbol', 'Pos %', 'Last'])
  await expect(page.locator('.current-row .watch-company')).toBeVisible()
  await button(page, 'Quotes').click()
  await expect(table.getByRole('columnheader', { name: /^Pos %/ })).toHaveAttribute(
    'aria-sort',
    'ascending',
  )
  await button(page, 'Columns').click()
  await expect(field(page, 'Column set')).toHaveValue('Day levels')
  await button(page, 'Delete…').click()
  await button(page, 'Keep set').click()
  await button(page, 'Delete…').click()
  await button(page, 'Delete set').click()
  await expect(field(page, 'Column set').locator('option[value="Day levels"]')).toHaveCount(0)
  await button(page, 'Cancel').click()
  expect(writes).toEqual([])
})

test('phone quote displays share the same filtered symbols, table controls and chart actions', async ({
  browser,
}) => {
  const context = await browser.newContext({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 320, height: 660 },
  })
  try {
    const page = await context.newPage()
    await quotes(page)
    await expect(field(page, 'Quote view')).toHaveValue('Cards')
    await expect(page.locator('.qv-card').first()).toBeVisible()
    await fits(page, '.qv')
    await fits(page, '.qv-grid')
    await button(page, 'Columns').tap()
    await field(page, 'Column set').selectOption('Liquidity')
    await fits(page, 'dialog')
    await button(page, 'Apply columns').tap()
    await field(page, 'Filter displayed symbols').fill('AMD')
    const card = page.locator('.qv-card')
    await expect(card).toHaveCount(1)
    await field(page, 'Quote view').selectOption('Compact')
    await expect(card.locator('dd span')).toHaveCount(2)
    await expect(card.locator('[data-field=ask]')).toBeVisible()
    await field(page, 'Sort quotes by').selectOption('spreadPct')
    await button(page, 'Sort ascending').tap()
    await fits(page, '.qv-grid')
    await field(page, 'Quote view').selectOption('Heatmap')
    await expect(card.locator('[data-field=change]')).toBeVisible()
    await expect(card).toHaveCSS('background-color', /rgb|color/)
    await fits(page, '.qv-grid')
    await page.setViewportSize({ width: 635, height: 320 })
    await expect(card).toHaveCount(1)
    await fits(page, '.qv')
    await field(page, 'Quote view').selectOption('Table')
    await expect(
      page.getByRole('table', { name: 'MarketWatch quotes' }).locator('tbody tr'),
    ).toHaveCount(1)
    await field(page, 'Quote view').selectOption('Cards')
    await card.getByRole('button', { name: 'Chart' }).tap()
    await expect(page.locator('.symbol-lookup')).toHaveText('AMD')
  } finally {
    await context.close()
  }
})
