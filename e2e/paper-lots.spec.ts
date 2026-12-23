import { expect, test, type Page } from '@playwright/test'

const key = 'current.paper.v1.demo'
const t = Date.parse('2026-12-17T04:59:59Z') / 1000
const day1 = '2026-12-16',
  day2 = '2026-12-17'
const fill = (id: string, qty: number, price: number, time = t, symbol = 'NVDA') => ({
  op: 'submit',
  id,
  time,
  wall: time * 1000,
  price,
  draft: { symbol, type: 'market', quantity: Math.abs(qty), side: qty > 0 ? 'buy' : 'sell' },
})
const fixture = [
  {
    ...fill('waiting', 7, 120),
    price: null,
    draft: { symbol: 'NVDA', type: 'limit', quantity: 7, side: 'buy', limitPrice: 120 },
  },
  fill('newer', 5, 100),
  { op: 'fill', id: 'waiting', time: t, price: 115 },
  fill('other', 1, 200, t, 'AAPL'),
  fill('third', 4, 90, t + 1),
  fill('exit', -8, 120, t + 2),
]
const serialize = (events: unknown[]) => JSON.stringify({ v: 1, source: 'demo', events })
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const click = (p: Page, name: string) => button(p, name).click()
const modal = (p: Page) => p.getByRole('dialog', { name: 'Paper share lots' })
const fields = (p: Page, name: string) => modal(p).getByLabel(name, { exact: true })
const rows = (p: Page, name: string) =>
  modal(p).getByRole('table', { name, exact: true }).locator('tbody tr')
const account = (p: Page) => p.evaluate((k) => localStorage.getItem(k), key)
const screen = async (p: Page, label: string) => {
  if (process.env.LANE_DIR)
    await p.screenshot({ path: process.env.LANE_DIR + '/paper-lots-' + label + '.jpg', quality: 78 })
}
async function open(p: Page, events: unknown[] = fixture) {
  const unexpected: string[] = []
  p.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (req.method() !== 'GET' || /^\/api\/(orders?|portfolio|trade|private|stream)/.test(path))
      unexpected.push(path)
  })
  p.on('websocket', () => unexpected.push('socket'))
  await p.addInitScript(({ k, v }) => localStorage.setItem(k, v), { k: key, v: serialize(events) })
  await p.goto('/demo')
  await click(p, 'Monitor')
  await click(p, 'Account Statement')
  await expect(button(p, 'Compare share lots')).toBeVisible()
  return unexpected
}

test('compares the same paper fills across four methods and traces every sale to its buys without changing the account', async ({
  page,
}) => {
  const unexpected = await open(page)
  const before = await account(page)
  const statement = page.getByRole('region', { name: 'Paper account statement' })
  const totals = await statement.locator('.tw-stats').innerText()
  await click(page, 'Compare share lots')
  await expect(fields(page, 'Lot symbol')).toBeFocused()
  await expect(fields(page, 'Lot symbol')).toHaveValue('NVDA')
  await expect(modal(page)).toContainText('Hypothetical')
  await expect(modal(page)).toContainText('8 shares')
  const methods = rows(page, 'Share lot methods')
  await expect(methods).toHaveCount(4)
  await expect(methods.nth(0).locator('td')).toHaveText([
    'FIFO',
    '$115.00',
    '$115.00',
    '$820.00',
    '$657.76',
    '$772.76',
  ])
  await expect(methods.nth(1)).toContainText('$140.00')
  await expect(methods.nth(2)).toContainText('$55.00')
  await expect(methods.nth(3)).toContainText('$200.00')
  const opens = rows(page, 'Open lots')
  await expect(opens).toHaveCount(2)
  await expect(opens.first().locator('td')).toHaveText([
    '2',
    '2026-12-16 23:59:59',
    '7',
    '4',
    '$115.00',
    '$460.00',
    '$738.88',
    '$278.88',
  ])
  await click(page, 'Disposals')
  const sales = rows(page, 'Disposals')
  for (const [name, expected] of [
    [
      'FIFO',
      [
        ['1', '5'],
        ['2', '3'],
      ],
    ],
    [
      'LIFO',
      [
        ['4', '4'],
        ['2', '4'],
      ],
    ],
    [
      'High cost',
      [
        ['2', '7'],
        ['1', '1'],
      ],
    ],
    [
      'Low cost',
      [
        ['4', '4'],
        ['1', '4'],
      ],
    ],
  ] as const) {
    await click(page, name)
    await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true')
    await expect(sales).toHaveCount(2)
    for (const [i, [number, shares]] of expected.entries()) {
      await expect(sales.nth(i).locator('td').first()).toHaveText('5')
      await expect(sales.nth(i).locator('td').nth(2)).toHaveText(number)
      await expect(sales.nth(i).locator('td').nth(4)).toHaveText(shares)
    }
  }
  await screen(page, 'desktop')
  await click(page, 'Timeline')
  await expect(rows(page, 'Timeline')).toHaveCount(4)
  await expect(rows(page, 'Timeline').first().locator('td').nth(4)).toHaveText('$100.00')
  await expect(rows(page, 'Timeline').nth(1).locator('td').nth(4)).toHaveText('$115.00')
  await fields(page, 'Lot symbol').selectOption('AAPL')
  await expect(rows(page, 'Timeline')).toHaveCount(1)
  await click(page, 'Disposals')
  await expect(modal(page)).toContainText('No sales in this range.')
  await page.keyboard.press('Escape')
  await expect(button(page, 'Compare share lots')).toBeFocused()
  expect(await statement.locator('.tw-stats').innerText()).toBe(totals)
  expect(await account(page)).toBe(before)
  expect(unexpected).toEqual([])
})

test('shares statement filters on entry, handles New York midnight, historical marks and independent edits', async ({
  page,
}) => {
  await open(page)
  await page.getByLabel('Filter fills').selectOption('NVDA')
  await page.getByLabel('Fills from').fill(day2)
  await click(page, 'Compare share lots')
  const start = fields(page, 'Lots from'),
    end = fields(page, 'Lots through')
  await expect(start).toHaveValue(day2)
  await click(page, 'Disposals')
  await expect(rows(page, 'Disposals')).toHaveCount(2)
  await expect(rows(page, 'Disposals').first()).toContainText(day1)
  await click(page, 'Timeline')
  await expect(rows(page, 'Timeline')).toHaveCount(2)
  await end.fill(day1)
  await expect(modal(page).getByRole('alert')).toContainText('From on or before Through')
  await expect(rows(page, 'Share lot methods')).toHaveCount(0)
  await start.fill('')
  await expect(modal(page)).toContainText('12 shares')
  await expect(modal(page)).toContainText('Mark unavailable')
  await expect(modal(page)).not.toContainText('184.72')
  await expect(rows(page, 'Share lot methods').first().locator('td')).toHaveText([
    'FIFO',
    '$0.00',
    '$0.00',
    '$1,305.00',
    '—',
    '—',
  ])
  await click(page, 'All dates')
  await expect(rows(page, 'Timeline')).toHaveCount(4)
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('Fills from')).toHaveValue(day2)
})

test('a frozen-clock paper round trip preserves the true journal order after the position closes', async ({
  page,
}) => {
  const unexpected = await open(page, [])
  for (const [side, quote] of [
    ['buy', 'ask'],
    ['sell', 'bid'],
  ]) {
    await click(page, 'Trade')
    await click(page, 'Stage NVDA paper ' + side + ' at ' + quote)
    await page.getByLabel('Quantity', { exact: true }).fill('2')
    await click(page, 'Review paper ' + side + ' · NVDA')
    await click(page, 'Confirm paper ' + side)
    await expect(page.locator('.ticket-foot')).toContainText(side === 'buy' ? '2 sh' : '0 sh')
    await click(page, 'Monitor')
    await click(page, 'Compare share lots')
    if (side === 'buy') {
      await expect(rows(page, 'Open lots')).toHaveCount(1)
      await page.keyboard.press('Escape')
    }
  }
  const before = await account(page)
  await expect(modal(page)).toContainText('No open shares at this cutoff')
  await click(page, 'Disposals')
  await expect(rows(page, 'Disposals').first().locator('td').last()).toHaveText('−$0.04')
  await click(page, 'Timeline')
  await expect(rows(page, 'Timeline').first()).toContainText('Buy')
  await expect(rows(page, 'Timeline').last()).toContainText('Sell')
  expect(await account(page)).toBe(before)
  expect(unexpected).toEqual([])
})

test('a queued-only symbol filter never silently substitutes another symbol', async ({ page }) => {
  const working = {
    ...fixture[0],
    draft: { symbol: 'TSLA', side: 'buy', type: 'limit', limitPrice: 1, quantity: 1 },
  }
  await open(page, [working, fill('n', 1, 100)])
  await page.getByLabel('Filter fills').selectOption('TSLA')
  await click(page, 'Compare share lots')
  await expect(fields(page, 'Lot symbol')).toHaveValue('TSLA')
  await expect(modal(page)).toContainText('No fills for this symbol')
  await expect(modal(page).getByRole('table')).toHaveCount(0)
  await fields(page, 'Lot symbol').selectOption('NVDA')
  await expect(rows(page, 'Open lots')).toHaveCount(1)
})

test('an invalid external update and a reset immediately remove stale lots', async ({ page }) => {
  await open(page)
  await click(page, 'Compare share lots')
  await expect(rows(page, 'Open lots')).toHaveCount(2)
  const replace = (v: string) =>
    page.evaluate(
      ({ k, v }) => {
        localStorage.setItem(k, v)
        window.dispatchEvent(new StorageEvent('storage', { key: k, newValue: v }))
      },
      { k: key, v },
    )
  await replace('{bad')
  await expect(modal(page).getByRole('alert')).toContainText('Lot comparison unavailable')
  await expect(modal(page).getByRole('table')).toHaveCount(0)
  await replace(serialize([]))
  await expect(modal(page)).toContainText('No confirmed paper share fills')
  await expect(modal(page).getByRole('table')).toHaveCount(0)
  await replace(serialize([fill('restart', 2, 20)]))
  await expect(rows(page, 'Open lots')).toHaveCount(1)
  await expect(rows(page, 'Open lots').first()).toContainText('$40.00')
})

test('large histories paginate without truncating totals and preserve original fill numbers', async ({
  page,
}) => {
  const inputs = Array.from({ length: 51 }, (_, i) => fill('n' + i, 1, 20 + i))
  await open(page, inputs)
  await click(page, 'Compare share lots')
  await expect(modal(page)).toContainText('51 shares')
  await expect(rows(page, 'Open lots')).toHaveCount(50)
  await modal(page).getByRole('button', { name: 'Next', exact: true }).click()
  await expect(rows(page, 'Open lots')).toHaveCount(1)
  await expect(rows(page, 'Open lots').first().locator('td').first()).toHaveText('51')
  await click(page, 'Timeline')
  await expect(rows(page, 'Timeline')).toHaveCount(50)
})

test('phone and landscape layouts keep controls and allocations accessible', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await open(page)
  await click(page, 'Compare share lots')
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await modal(page).evaluate((node) => node.scrollTo(0, 0))
    await screen(page, 'comparison-' + width)
    await click(page, 'High cost')
    await click(page, 'Disposals')
    await expect(rows(page, 'Disposals')).toHaveCount(2)
    await rows(page, 'Disposals').first().scrollIntoViewIfNeeded()
    for (const selector of [
      'dialog.modal',
      '.paper-lots',
      '.lot-filters',
      '.lot-comparison',
      '.lot-views',
      '.paper-lots .tw-scroll',
    ])
      expect(
        await page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        selector,
      ).toBe(true)
    await screen(page, 'sales-' + width)
    await click(page, 'Timeline')
    await expect(rows(page, 'Timeline')).toHaveCount(4)
    await click(page, 'Open lots')
  }
  await page.keyboard.press('Escape')
  await expect(button(page, 'Compare share lots')).toBeFocused()
})
