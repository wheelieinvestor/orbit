import { expect, test, type Page } from '@playwright/test'
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const click = (p: Page, name: string) => button(p, name).click()
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const script = 'declare lower; plot one = 42; plot balance = CompoundValue(1, balance[1] + 1, 1);'
async function save(page: Page) {
  await page.goto('/demo')
  await click(page, 'Tools')
  await field(page, 'Strategy script').fill(script)
  await click(page, 'Formula library')
  await field(page, 'Formula name').fill('Bar count')
  await click(page, 'Save as new')
  await expect(page.getByRole('dialog').locator('pre')).toHaveText(script)
  await click(page, 'Favorite formula')
  await expect(button(page, 'Favorite formula')).toHaveAttribute('aria-pressed', 'true')
  await click(page, 'Close dialog')
  await click(page, 'Run test')
  await expect(page.locator('.sl-legend')).toContainText('balance')
}
test('Saved scripts drive the chosen custom quote, reject invalid edits and preserve the previous editor draft', async ({
  page,
}) => {
  await save(page)
  await click(page, 'MarketWatch')
  await click(page, 'Quotes')
  const filter = field(page, 'Filter displayed symbols')
  await filter.fill('AAPL')
  await click(page, 'Custom quote')
  await field(page, 'Quote formula').fill('plot bad = close[-1]')
  await expect(button(page, 'Calculate column')).toBeDisabled()
  await field(page, 'Quote study').selectOption({ label: '★ Bar count' })
  await field(page, 'Formula output').selectOption({ label: 'balance' })
  await click(page, 'Calculate column')
  await expect(page.locator('.fl-status')).toContainText('1 of 1 available')
  await expect(page.locator('[data-field="custom"]').first()).toHaveText(/^\d[\d,]*$/)
  await expect(page.locator('[data-field="custom"]').first()).not.toHaveText('42')
  await filter.fill('')
  await expect(page.locator('[data-field="custom"]').filter({ hasText: '—' }).first()).toBeVisible()
  await click(page, 'Remove column')
  await expect(page.locator('[data-field="custom"]')).toHaveCount(0)
  await page.reload()
  await click(page, 'Tools')
  await field(page, 'Strategy script').fill('plot saved = low;')
  await click(page, 'Formula library')
  await field(page, 'Saved formulas').selectOption({ label: '★ Bar count' })
  await click(page, 'Load in editor')
  await expect(field(page, 'Strategy script')).toHaveValue(script)
  await field(page, 'Load example').selectOption('custom')
  await expect(field(page, 'Strategy script')).toHaveValue('plot saved = low;')
  await field(page, 'Load example').selectOption('Short breakdown')
  await click(page, 'Run test')
  await expect(page.locator('.sl-blotter')).toContainText('Short')
})
test('A saved study is scoped to one tile, honors placement and sees only replay history', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await save(page)
  await click(page, 'Charts')
  const first = page.locator('.ct-chart').first()
  const studies = first.getByRole('button', { name: 'Studies', exact: true })
  await studies.click()
  await field(page, 'Chart formula').selectOption({ label: '★ Bar count' })
  await field(page, 'Formula placement').selectOption('price')
  await field(page, 'Formula placement').selectOption('lower')
  await page.keyboard.press('Escape')
  const legend = first.locator('.ct-formula-values')
  await expect(legend).toContainText('balance')
  await expect(page.locator('.ct-formula-values')).toHaveCount(1)
  await page.reload()
  await expect(legend).toContainText('Bar count')
  const number = async () =>
    Number((await legend.locator('span').last().innerText()).replace(/[^0-9.]/g, ''))
  const all = await number()
  expect(all).toBeGreaterThan(20)
  await first.getByRole('button', { name: 'Full screen', exact: true }).click()
  await first.getByRole('button', { name: 'Bar replay', exact: true }).click()
  await expect.poll(number).toBeLessThan(all)
  await first.getByRole('button', { name: 'Bar replay', exact: true }).click()
  await expect.poll(number).toBe(all)
  await studies.click()
  await field(page, 'Chart formula').selectOption('')
  await expect(legend).toHaveCount(0)
  expect(errors).toEqual([])
})
test('Keyboard and pointer symbol shortcuts preserve the ticker when entering another page', async ({
  page,
}) => {
  await page.goto('/demo')
  await page.locator('.ticker-row[data-symbol="AAPL"]').click({ button: 'right' })
  await expect(page.getByRole('dialog')).toContainText('AAPL')
  await page.locator('.qa-symbol-menu button').filter({ hasText: 'Strategy Lab' }).click()
  await expect(page.locator('.sl-header b')).toHaveText('AAPL')
  await page.locator('.ticker-row[data-symbol="TSLA"]').press('Shift+F10')
  await page.locator('.qa-symbol-menu button').filter({ hasText: 'Price alert' }).click()
  await expect(page.locator('.jr-alert-form .jr-top b')).toHaveText('TSLA')
  await click(page, 'Close dialog')
  await expect(page.locator('.symbol-lookup')).toHaveText('TSLA')
})
async function detachedAlert(page: Page) {
  await page.goto('/demo')
  await click(page, 'Chart layout')
  const child = page.waitForEvent('popup')
  await page.getByText('Open linked chart', { exact: true }).click()
  const win = await child
  await expect(win.locator('canvas').first()).toBeVisible()
  await click(win, 'Drawings')
  await click(win, 'Enter price level')
  await field(win, 'Level price').fill('123.45')
  await click(win, 'Add level')
  await click(win, 'Drawings')
  await click(win, 'Manage drawings')
  await click(win, 'Edit Horizontal level 1')
  await click(win, 'Alert above')
  await expect(field(win, 'Alert price')).toHaveValue('123.45')
  return win
}
test('Closing the detached price alert review does not leave a stale dialog in the main window', async ({
  page,
}) => {
  const win = await detachedAlert(page)
  await win.close()
  await page.keyboard.press('Alt+k')
  await expect(page.getByRole('searchbox', { name: 'Search tools and workspaces' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('a hidden detached owner releases its shortcut before the browser marks its window closed', async ({
  page,
}) => {
  const win = await detachedAlert(page)
  // During pagehide the owner still has its WindowProxy. Dispatch both events
  // while it is alive, instead of relying on browser-specific close timing.
  await win.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')))
  expect(win.isClosed()).toBe(false)
  await page.keyboard.press('Alt+k')
  await expect(page.getByRole('searchbox', { name: 'Search tools and workspaces' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await win.close()
})
