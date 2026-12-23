import { test, expect, type Page } from '@playwright/test'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const click = (p: Page, name: string) => button(p, name).click()
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const dialog = (p: Page, n: number) => p.getByRole('dialog', { name: 'Option link ' + n })
async function prepare(page: Page) {
  await page.goto('/demo')
  await click(page, 'Options')
  await expect(button(page, 'Inspect strike 185')).toBeVisible()
}
async function configure(page: Page, ids: number[]) {
  await click(page, 'Customize option columns')
  for (const n of ids)
    await page.getByRole('checkbox', { name: 'Send to [' + n + ']', exact: true }).check()
  await click(page, 'Apply columns')
}
test('nine mirrored action columns leave the draft untouched until an explicit replacement', async ({
  page,
}) => {
  const writes: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET') writes.push(r.method())
  })
  await prepare(page)
  await click(page, 'Buy 185 put at ask')
  await configure(page, [1, 2, 3, 4, 5, 6, 7, 8, 9])
  const row = page.locator('tr[data-strike="185"]')
  await expect(row.locator('.oc-destination button')).toHaveText([
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
    '7',
    '8',
    '9',
    '9',
    '8',
    '7',
    '6',
    '5',
    '4',
    '3',
    '2',
    '1',
  ])
  await click(page, 'Send 185 call to 9')
  await click(page, 'Send 185 put to 1')
  await expect(field(page, 'Entry price for 185 put')).toHaveValue('1.66')
  await click(page, 'Inspect option link 9')
  const link = dialog(page, 9)
  await expect(link).toContainText('NVDA261218C00185000')
  await expect(link.locator('svg[role=slider]')).toBeVisible()
  await link.getByRole('button', { name: 'Sell · Bid 1.38' }).click()
  await expect(link).toContainText('Max loss Unlimited')
  await click(page, 'Replace simulated legs')
  await expect(field(page, 'Entry price for 185 put')).toHaveCount(0)
  await expect(field(page, 'Entry price for 185 call')).toHaveValue('1.38')
  await expect(button(page, 'Sell 185 call at bid')).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(button(page, 'Send 185 call to 9')).toHaveAttribute('aria-pressed', 'false')
  await expect(button(page, 'Inspect option link 9')).toHaveCount(0)
  expect(writes).toEqual([])
})

test('the link follows a stored contract across dates and tickers without substituting its neighbors', async ({
  page,
}) => {
  await prepare(page)
  await click(page, 'Inspect strike 185')
  await field(page, 'Option link destination').selectOption('8')
  await click(page, 'Send put')
  await field(page, 'Expiration').selectOption('2026-12-24')
  await click(page, 'Inspect option link 8')
  await expect(dialog(page, 8)).toContainText('NVDA261218P00185000')
  await expect(button(page, 'Use in risk profile')).toHaveCount(0)
  await click(page, 'Open NVDA · 2026-12-18')
  await expect(field(page, 'Expiration')).toHaveValue('2026-12-18')
  await page.locator('.ticker-row[data-symbol="AAPL"]').click()
  if (!(await field(page, 'Expiration').isVisible())) await click(page, 'Options')
  await expect(page.locator('.op-market b')).toHaveText('AAPL')
  await click(page, 'Inspect option link 8')
  await click(page, 'Open NVDA · 2026-12-18')
  await expect(page.locator('.op-market b')).toHaveText('NVDA')
  await expect(field(page, 'Expiration')).toHaveValue('2026-12-18')
  await click(page, 'Inspect option link 8')
  await expect(dialog(page, 8)).toContainText('Ask 1.66')
  await click(page, 'Clear link 8')
  await expect(page.getByRole('group', { name: 'Linked options' })).toHaveCount(0)
})

test('a detached chain receives and rechecks a changed contract and supports arrow navigation', async ({
  page,
}) => {
  await prepare(page)
  await configure(page, [1])
  await click(page, 'Workspaces')
  const popup = page.waitForEvent('popup')
  await click(page, 'Order gadget')
  const child = await popup
  await click(child, 'Options')
  await button(child, 'Buy 185 call at ask').press('ArrowRight')
  await expect(button(child, 'Buy 185 put at ask')).toBeFocused()
  await click(page, 'Send 185 call to 1')
  await click(child, 'Inspect option link 1')
  await expect(dialog(child, 1)).toContainText('NVDA261218C00185000')
  await click(page, 'Send 185 put to 1')
  await expect(dialog(child, 1)).toContainText('This link changed')
  await expect(button(child, 'Use in risk profile')).toHaveCount(0)
  await click(child, 'Review new contract')
  await click(child, 'Use in risk profile')
  await expect(field(child, 'Entry price for 185 put')).toHaveValue('1.66')
  await expect(field(page, 'Entry price for 185 put')).toHaveCount(0)
  await child.close()
})

test('the 320px chain can send direct from strike details and model a linked contract', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await prepare(page)
  await click(page, 'Inspect strike 185')
  await click(page, 'Send call')
  await click(page, 'Inspect option link 1')
  const view = dialog(page, 1)
  await expect(view.locator('.op-plot-surface')).toBeVisible()
  expect(await view.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  await click(page, 'Use in risk profile')
  await expect(field(page, 'Entry price for 185 call')).toHaveValue('1.40')
  await click(page, 'Chain')
  await click(page, 'Inspect option link 1')
  await page.setViewportSize({ width: 844, height: 390 })
  await click(page, 'Clear link 1')
  await expect(button(page, 'Risk (1)')).toBeVisible()
})
