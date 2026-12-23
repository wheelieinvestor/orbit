import { test, expect, type Page } from '@playwright/test'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const click = (p: Page, name: string) => button(p, name).click()
const risk = (p: Page) => p.getByRole('region', { name: 'Simulated options risk' })
const summary = (p: Page) => risk(p).locator('.op-measures dd')
const stock = (p: Page) => p.getByRole('group', { name: 'Simulated stock leg' })
const slices = (p: Page) => p.getByRole('table', { name: 'Estimated position P/L by underlying price' })
const screenshot = async (p: Page, name: string) => {
  if (process.env.LANE_DIR)
    await p.screenshot({ path: process.env.LANE_DIR + '/mixed-' + name + '.jpg', quality: 78 })
}

test('a covered call stays model-only from Add Simulated Trades through Risk Profile, Probability and reload', async ({
  page,
}) => {
  const writes: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() !== 'GET' || /\/api\/(order|private|trade|portfolio)/.test(path)) writes.push(path)
  })
  await page.goto('/demo')
  await click(page, 'Analyze')
  await expect(button(page, 'Add Simulated Trades')).toHaveAttribute('aria-pressed', 'true')
  await screenshot(page, 'examples')
  await click(page, 'Covered call')
  await expect(stock(page)).toContainText('Long 100 shares @ $184.72')
  await expect(summary(page)).toHaveText(['$18,334', '$166', '$18,334', '$183.34'])
  await expect(button(page, 'Paper & test')).toHaveCount(0)
  await expect(button(page, 'Compare option expirations')).toBeDisabled()
  await click(page, 'Risk Profile')
  await expect(stock(page)).toContainText('Covered call')
  await expect(slices(page).getByRole('row', { name: /Spot/ })).toContainText('$138')
  await field(page, 'Price slice interval').selectOption('breaks')
  await expect(slices(page).getByRole('row', { name: /B\/E/ }).getByRole('cell').last()).toHaveText('$0')
  await field(page, 'Price slice interval').selectOption('custom')
  await field(page, 'Custom slice price').fill('184.1234')
  await expect(
    slices(page)
      .getByRole('row', { name: /Custom/ })
      .getByRole('cell')
      .first(),
  ).toHaveText('184.1234')
  await field(page, 'Custom slice price').fill('300')
  await expect(
    slices(page)
      .getByRole('row', { name: /Custom/ })
      .getByRole('cell')
      .last(),
  ).toHaveText('$166')
  await field(page, 'Custom slice price').fill('0')
  await expect(
    slices(page)
      .getByRole('row', { name: /Custom/ })
      .getByRole('cell')
      .last(),
  ).toHaveText('-$18,334')
  await field(page, 'Custom slice price').fill('-1')
  await expect(slices(page).getByRole('row', { name: /Custom/ })).toHaveCount(0)
  await field(page, 'Price slice interval').selectOption('5')
  await screenshot(page, 'risk')
  await click(page, 'Probability Analysis')
  const odds = page.getByRole('region', { name: 'Probability' })
  await expect(odds).toContainText('Long 100 shares @ $184.72')
  await expect(odds).toContainText('$183.34')
  await expect(odds).toContainText('$138')
  await click(page, 'Add Simulated Trades')
  await page.reload()
  await expect(stock(page)).toContainText('Covered call')
  await expect(button(page, 'Paper & test')).toHaveCount(0)
  await click(page, 'Monitor')
  await expect(page.locator('.monitor .totals')).toContainText('$100,000')
  await expect(page.locator('.monitor .paper-lots')).toHaveCount(0)
  expect(await page.evaluate(() => sessionStorage.getItem('current.v1.option-ledger.demo'))).toBeNull()
  expect(writes).toEqual([])
})

test('an individual contract scan cannot inherit shares from the mixed probability model', async ({
  page,
}) => {
  await page.goto('/demo')
  await click(page, 'Options')
  await click(page, 'Covered call')
  await click(page, 'Analyze options')
  const dialog = page.getByRole('dialog', { name: /Options analysis/ })
  await dialog.getByRole('button', { name: /^Filters/ }).click()
  await dialog.getByLabel('Min strike').fill('185')
  await dialog.getByLabel('Max strike').fill('185')
  await click(page, '185 Call')
  await expect(dialog).toContainText('Simulated buy · 185 call @ 1.40')
  await expect(dialog).not.toContainText('Long 100 shares')
  await expect(dialog).toContainText('$186.4')
  await click(page, 'Use staged position')
  await expect(dialog).toContainText('Long 100 shares')
  await expect(dialog).toContainText('$183.34')
})

test('a detached mixed simulation is editable in its own window and isolated from the main ticket', async ({
  page,
}) => {
  await page.goto('/demo')
  await click(page, 'Workspaces')
  const popup = page.waitForEvent('popup')
  await click(page, 'Order gadget')
  const view = await popup
  await click(view, 'Options')
  await click(view, 'Protective put')
  await click(view, 'Edit shares')
  await field(view, 'Share entry price').fill('173.15')
  await click(view, 'Apply shares')
  await expect(stock(view)).toContainText('$173.15')
  if (await button(view, 'Chain').isVisible()) await click(view, 'Chain')
  await expect(button(view, 'Paper & test')).toHaveCount(0)
  await click(page, 'Options')
  await expect(button(page, 'Paper & test')).toBeEnabled()
  await click(page, 'Buy 185 call at ask')
  await expect(stock(page)).toContainText('Add shares')
  await expect(summary(page).nth(0)).toHaveText('$140')
  await click(view, 'Close gadget')
})

test('long or short basis validation, leg edits, date isolation and explicit removal', async ({
  page,
}) => {
  await page.goto('/demo')
  await click(page, 'Trade')
  await click(page, 'Sell 185 call at bid')
  await expect(summary(page).nth(2)).toHaveText('Unlimited')
  await click(page, 'Add shares')
  const qty = field(page, 'Number of shares')
  const basis = field(page, 'Share entry price')
  await qty.fill('0')
  await expect(button(page, 'Apply shares')).toBeDisabled()
  await qty.fill('1.5')
  await expect(button(page, 'Apply shares')).toBeDisabled()
  await qty.fill('100')
  await basis.fill('180.12345')
  await expect(button(page, 'Apply shares')).toBeDisabled()
  await basis.fill('180')
  await click(page, 'Apply shares')
  await expect(summary(page)).toHaveText(['$17,862', '$638', '$17,862', '$178.62'])
  await click(page, 'Reprice')
  await expect(stock(page)).toContainText('Long 100 shares @ $180.00')
  await click(page, 'Sell 185 call at bid')
  await expect(stock(page)).toContainText('Shares + options')
  await expect(summary(page).nth(2)).toHaveText('Unlimited')
  await field(page, 'Expiration').selectOption('2026-12-24')
  await expect(stock(page)).toHaveCount(0)
  await expect(button(page, 'Paper & test')).toBeVisible()
  await field(page, 'Expiration').selectOption('2026-12-18')
  await expect(stock(page)).toContainText('Long 100 shares @ $180.00')
  await click(page, 'Edit shares')
  await field(page, 'Share direction').selectOption('short')
  await click(page, 'Apply shares')
  await expect(stock(page)).toContainText('Short 100 shares @ $180.00')
  await expect(summary(page).nth(2)).toHaveText('Unlimited')
  await click(page, 'Edit shares')
  await click(page, 'Use spot · $184.72')
  await click(page, 'Cancel')
  await expect(stock(page)).toContainText('Short 100 shares @ $180.00')
  await click(page, 'Edit shares')
  await click(page, 'Remove shares')
  await expect(stock(page)).toContainText('Add shares')
  await expect(button(page, 'Paper & test')).toBeEnabled()
  await expect(button(page, 'Compare option expirations')).toBeEnabled()
  await expect(summary(page)).toHaveText(['$276', '$276', 'Unlimited', '$186.38'])
})

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [568, 320],
  [844, 390],
  [1024, 640],
]) {
  test('a protective put is editable and clearable at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/demo')
    await click(page, 'Trade')
    await expect(button(page, 'Buy 185 call at ask')).toBeVisible()
    if (await button(page, 'Examples').isVisible()) await click(page, 'Examples')
    await screenshot(page, 'start-' + width)
    await click(page, 'Protective put')
    await expect(stock(page)).toContainText('Protective put')
    await expect(summary(page).nth(1)).toHaveText('Unlimited')
    await expect(summary(page).nth(2)).not.toHaveText('Unlimited')
    await screenshot(page, 'put-' + width)
    await click(page, 'Expand payoff graph')
    const graph = page.getByRole('dialog', { name: /Simulated P\/L/ })
    await expect(graph.getByRole('slider', { name: /Inspect underlying price/ })).toBeInViewport({
      ratio: 0.99,
    })
    await expect(graph.getByRole('slider', { name: /Inspect underlying price/ })).toBeFocused()
    await screenshot(page, 'plot-' + width)
    await graph.getByRole('button', { name: 'Close dialog' }).click()
    await click(page, 'Edit shares')
    const dialog = page.getByRole('dialog', { name: /Simulated shares/ })
    await expect(dialog).toBeVisible()
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await screenshot(page, 'edit-' + width)
    await field(page, 'Number of shares').fill('90')
    await click(page, 'Apply shares')
    await expect(stock(page)).toContainText('Long 90 shares')
    await expect(button(page, 'Paper & test')).toHaveCount(0)
    await expect
      .poll(() => page.locator('.op-workspace').evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(1)
    await click(page, 'Clear simulated legs')
    await click(page, 'Clear legs')
    await expect(stock(page)).toHaveCount(0)
    await click(page, 'Buy 185 call at ask')
    if (await button(page, 'Risk (1)').isVisible()) await click(page, 'Risk (1)')
    await expect(stock(page)).toContainText('Add shares')
    await expect(summary(page).nth(0)).toHaveText('$140')
  })
}
