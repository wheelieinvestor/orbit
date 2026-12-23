import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const click = (page: Page, name: string) => button(page, name).click()
const input = (page: Page, name: string) => page.getByLabel(name, { exact: true })
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
test.beforeEach(async ({ page }) => {
  await page.goto('/demo')
  await expect(page.locator('.headline b')).toHaveText('184.72')
})

test('All Products stages the quoted side and Account Statement reconciles only confirmed fills', async ({
  page,
}) => {
  const writes: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (req.method() !== 'GET' || /^\/api\/(orders?|portfolio|trade)/.test(url.pathname))
      writes.push(url.pathname)
  })
  await click(page, 'Trade')
  await click(page, 'Stage NVDA paper buy at ask')
  await expect(input(page, 'Order type')).toHaveValue('limit')
  await expect(input(page, 'Limit price')).toHaveValue('184.73')
  await input(page, 'Quantity').fill('2')
  await click(page, 'Review paper buy · NVDA')
  await expect(page.getByRole('dialog')).toContainText('$369.46')
  await click(page, 'Back')
  await click(page, 'Monitor')
  await click(page, 'Account Statement')
  const ledger = region(page, 'Paper account statement')
  const rows = ledger.getByRole('table', { name: 'Stock transactions' }).locator('tbody tr')
  await expect(rows).toHaveCount(0)
  await expect(button(page, 'Export fills')).toBeDisabled()
  for (const [side, quote, price] of [
    ['buy', 'ask', '184.73'],
    ['sell', 'bid', '184.71'],
  ]) {
    await click(page, 'Trade')
    await click(page, 'Stage NVDA paper ' + side + ' at ' + quote)
    await expect(input(page, 'Limit price')).toHaveValue(price)
    await input(page, 'Quantity').fill('2')
    await click(page, 'Review paper ' + side + ' · NVDA')
    await click(page, 'Confirm paper ' + side)
    await expect(page.locator('.ticket-foot')).toContainText(side === 'buy' ? '2 sh' : '0 sh')
  }
  await click(page, 'Monitor')
  await expect(rows).toHaveCount(2)
  await expect(ledger).toContainText('$99,999.96')
  await expect(ledger).toContainText('−$0.04')
  await input(page, 'Fills from').fill('2026-12-18')
  await expect(rows).toHaveCount(0)
  await expect(button(page, 'Export fills')).toBeDisabled()
  await input(page, 'Fills through').fill('2026-12-16')
  await expect(ledger.getByRole('alert')).toContainText('starting date')
  await click(page, 'Clear filters')
  await expect(rows).toHaveCount(2)
  const [file] = await Promise.all([page.waitForEvent('download'), click(page, 'Export fills')])
  expect(file.suggestedFilename()).toBe('orbit-paper-fills.csv')
  const csv = await readFile(await file.path(), 'utf8')
  expect(csv.trim().split(/\r?\n/)).toHaveLength(3)
  expect(csv).toContain(',NVDA,buy,limit,2,184.73,0,-369.46')
  expect(csv).toContain(',NVDA,sell,limit,2,184.71,0,369.42')
  await rows.first().getByRole('button', { name: 'NVDA' }).click()
  await expect(region(page, 'NVDA 1m chart')).toBeVisible()
  expect(writes).toEqual([])
})

test('Pairs Trader checks matched ratios and closes across both spreads without affecting Monitor', async ({
  page,
}) => {
  await click(page, 'Trade')
  await click(page, 'Pairs Trader')
  const pairs = region(page, 'Pairs Trader')
  await expect(pairs).toContainText('60 matched bars')
  await input(page, 'Trigger ratio').fill('0.25')
  await expect(pairs).toContainText('Reached')
  await input(page, 'Ratio trigger condition').selectOption('below')
  await expect(pairs).toContainText('Watching')
  await input(page, 'Left quantity').fill('0')
  await expect(button(page, 'Simulate long NVDA / short SPY')).toBeDisabled()
  await input(page, 'Left quantity').fill('10')
  await click(page, 'Simulate long NVDA / short SPY')
  await expect(input(page, 'Right symbol')).toBeDisabled()
  await expect(pairs).toContainText('Exit P/L −$1.20')
  await click(page, 'Close simulated pair')
  await expect(pairs).toContainText('10 × 10')
  await expect(input(page, 'Right symbol')).toBeEnabled()
  await click(page, 'Futures Trader')
  await expect(input(page, 'Replay instrument').locator('option:checked')).toHaveText('Index future')
  await click(page, 'Next tick')
  await expect(page.locator('.view-body')).toContainText('32/480')
  await click(page, 'Forex Trader')
  await expect(input(page, 'Replay instrument').locator('option:checked')).toHaveText(
    'EUR/USD · per euro',
  )
  await expect(page.locator('.view-body')).toContainText('31/480')
  await click(page, 'Monitor')
  await expect(button(page, 'Orders 0')).toBeVisible()
  await expect(button(page, 'Positions 0')).toBeVisible()
})

test('Analyze switches company metrics, economic observations and exact-series historical option prices', async ({
  page,
}) => {
  await click(page, 'Analyze')
  await click(page, 'Fundamentals')
  await expect(page.locator('.view-body')).toContainText('NVIDIA Corporation')
  await click(page, 'Annual')
  await input(page, 'Chart metric').selectOption({ label: 'Net income' })
  await expect(page.getByRole('group', { name: 'Net income by period' })).toBeVisible()
  await click(page, 'Earnings')
  await click(page, 'Revenue')
  await expect(page.getByRole('group', { name: 'Revenue by period' })).toBeVisible()
  await click(page, 'Economic Data')
  const econ = region(page, 'Economic Data')
  await expect(econ).toContainText('Fictional observations')
  await click(page, 'Older observations')
  await expect(econ).toContainText('2 / 16')
  await click(page, 'Yield curve')
  await expect(button(page, 'Yield curve')).toHaveAttribute('aria-pressed', 'true')
  await click(page, 'Inflation')
  await expect(econ).not.toContainText('Treasury display')
  await click(page, 'thinkBack')
  const history = region(page, 'thinkBack')
  await expect(history).toContainText('NVDA261218C00185000')
  await expect(history).toContainText('$25.00')
  await input(page, 'Contracts').fill('2')
  await input(page, 'Fee / contract / side').fill('0.65')
  await expect(history).toContainText('$47.40')
  const position = history.getByRole('combobox', { name: 'Position' })
  await position.selectOption({ label: 'Short' })
  await input(page, 'Multiplier').fill('50')
  await input(page, 'Underlying at expiry').fill('196')
  await click(page, 'Same day')
  await expect(position).toHaveValue('Short')
  await expect(input(page, 'Contracts')).toHaveValue('2')
  await expect(input(page, 'Fee / contract / side')).toHaveValue('0.65')
  await expect(input(page, 'Multiplier')).toHaveValue('50')
  await expect(input(page, 'Underlying at expiry')).toHaveValue('196')
  await expect(history.getByRole('combobox', { name: 'Price basis' })).toHaveValue('Open to close')
  await expect(history).toContainText('$41.40')
  await history.getByRole('combobox', { name: 'Right' }).selectOption({ label: 'Put' })
  await expect(history).toContainText('NVDA261218P00185000')
})

test('MarketWatch filters both lists and opens a linked chain or chart on the chosen symbol', async ({
  page,
}) => {
  await click(page, 'MarketWatch')
  await click(page, 'Quotes')
  const table = page.getByRole('table', { name: 'MarketWatch quotes' })
  await input(page, 'Filter displayed symbols').fill('AMD')
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await table.getByRole('button', { name: 'Chain' }).click()
  await expect(page.getByRole('table', { name: 'Options chain' })).toBeVisible()
  await expect(page.locator('.symbol-lookup')).toHaveText('AMD')
  await click(page, 'MarketWatch')
  await click(page, 'Index Watch')
  await input(page, 'Index Watch metric').selectOption('range')
  await input(page, 'Filter displayed symbols').fill('NVDA')
  await expect(region(page, 'Index Watch').getByRole('button', { name: /^Open .* chart$/ })).toHaveCount(
    1,
  )
  await click(page, 'Open NVDA chart')
  await expect(region(page, 'NVDA 1m chart')).toBeVisible()
})

test('Option and Spread Hacker wait for a scan, deduplicate tickers and link results to Options', async ({
  page,
}) => {
  await click(page, 'Scan')
  for (const mode of ['Option Hacker', 'Spread Hacker']) {
    await click(page, mode)
    const tool = region(page, mode)
    await tool.getByLabel('Scan universe').selectOption('custom')
    await tool.getByLabel('Custom tickers').fill('NVDA, AMD, AMD')
    if (mode === 'Spread Hacker') await tool.getByLabel('Spread type').selectOption('Iron condor')
    await expect(tool.getByRole('status')).toContainText('run a snapshot')
    await expect(tool).toContainText('2 symbols')
    const table = tool.getByRole('table', { name: mode + ' results' })
    await click(page, 'Run scan')
    const result = table.getByRole('button', { name: /^Open .* underlying options$/ })
    await expect(result.first()).toBeVisible()
    await tool.getByLabel('Filter results by ticker').fill('AMD')
    await expect(result.first()).toHaveAccessibleName(/^Open AMD /)
    if (mode === 'Spread Hacker') {
      await expect(table.getByRole('columnheader', { name: 'Max loss' })).toBeVisible()
      await result.first().click()
      await expect(page.locator('.symbol-lookup')).toHaveText('AMD')
      await expect(page.getByRole('table', { name: 'Options chain' })).toBeVisible()
    }
  }
})
