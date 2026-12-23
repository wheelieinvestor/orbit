import { test, expect, type Page } from '@playwright/test'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const click = (p: Page, name: string) => button(p, name).click()
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const errors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page, context }) => {
  const events: string[] = []
  errors.set(page, events)
  page.on('pageerror', (e) => events.push(e.message))
  context.on('page', (view) => view.on('pageerror', (e) => events.push(e.message)))
  context.on('request', (request) => {
    const url = new URL(request.url())
    if (
      url.protocol !== 'data:' &&
      (url.hostname !== '127.0.0.1' ||
        request.method() !== 'GET' ||
        /\/api\/(orders?|portfolio|private|trade)/.test(url.pathname))
    )
      events.push(url.pathname)
  })
  await page.goto('/demo')
})
test.afterEach(({ page }) => {
  expect(errors.get(page)).toEqual([])
})
async function open(p: Page) {
  await click(p, 'Workspaces')
  const popup = p.waitForEvent('popup')
  await click(p, 'Order gadget')
  const gadget = await popup
  await expect(gadget).toHaveTitle(/NVDA · Paper order gadget/)
  await expect(gadget.locator('.order-gadget')).toBeVisible()
  await expect(gadget.locator('.order-gadget')).toHaveCSS('display', 'flex')
  return gadget
}
test('the second paper ticket owns its shortcuts, dialogs, linked quotes and price ladder', async ({
  page,
}) => {
  await click(page, 'Ticket')
  const view = await open(page)
  expect(await view.evaluate(() => window.opener === null)).toBe(true)
  expect(view.url()).toBe('about:blank')
  await view.keyboard.press('Alt+s')
  await expect(field(view, 'Order type')).toHaveValue('limit')
  await expect(field(view, 'Limit price')).toHaveValue('184.71')
  await expect(field(page, 'Order type')).toHaveValue('market')
  await page.keyboard.press('Alt+b')
  await expect(field(page, 'Limit price')).toHaveValue('184.73')
  await expect(field(view, 'Limit price')).toHaveValue('184.71')
  await click(view, 'Price ladder')
  const bid = view.getByRole('button', { name: /Stage paper buy NVDA at 184\.71 ·/ })
  await bid.press('ArrowRight')
  await expect(
    view.getByRole('button', { name: /Stage paper sell NVDA at 184\.71( ·|$)/ }),
  ).toBeFocused()
  await click(view, 'Ladder columns')
  await expect(view.getByRole('dialog', { name: 'Ladder columns' })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await view.keyboard.press('Escape')
  await click(view, 'Ticket')
  await click(view, 'Stage NVDA paper buy at ask')
  await click(view, 'Review paper buy · NVDA')
  await click(view, 'Confirm paper buy')
  await expect(view.getByRole('status')).toContainText('Paper fill')
  await page.locator('.ticker-row[data-symbol="AAPL"]').click()
  await expect(view).toHaveTitle(/NVDA/)
  await field(view, 'Order gadget link').selectOption('0')
  await expect(view).toHaveTitle(/AAPL/)
  await expect(button(view, 'Confirm paper buy')).toHaveCount(0)
  await click(view, 'Find gadget symbol')
  await field(view, 'Search symbol or company').fill('MSFT')
  await field(view, 'Search symbol or company').press('Enter')
  await expect(view).toHaveTitle(/MSFT/)
  await expect(button(page, 'Find a symbol')).toContainText('AAPL')
  await page.reload()
  await expect.poll(() => view.isClosed()).toBe(true)
})
test('options drafts stay separate, lazy styles arrive and the open desk sees a single paper ledger', async ({
  page,
}) => {
  const view = await open(page)
  await click(view, 'Options')
  const pane = view.locator('.op-workspace')
  await expect(pane).toHaveCSS('position', 'relative')
  await click(view, 'Call spread')
  if (!(await button(view, 'Paper & test').isVisible())) await click(view, 'Chain')
  await click(page, 'Options')
  await expect(button(page, 'Call spread')).toBeVisible()
  await click(page, 'Monitor')
  await click(view, 'Paper & test')
  await click(view, 'Review paper spread')
  await click(view, 'Confirm paper open')
  await expect(page.getByText(/Paper options · 1 open/)).toBeVisible()
  await click(view, 'Close dialog')
  await click(view, 'Paper & test')
  await click(view, 'Review close')
  await click(view, 'Confirm paper close')
  await expect(page.getByText(/Paper options · 0 open/)).toBeVisible()
  await click(view, 'Close dialog')
  await click(view, 'Close gadget')
  await expect.poll(() => view.isClosed()).toBe(true)
  await click(page, 'Options')
  await expect(button(page, 'Call spread')).toBeVisible()
})
test('Window manager respects existing windows and removes closed tabs', async ({ page }) => {
  const view = await open(page)
  await click(page, 'Workspaces')
  await click(page, 'Window manager…')
  const manager = page.getByRole('dialog', { name: 'Window manager' })
  await expect(manager.getByRole('region', { name: 'Order gadget' })).toContainText('NVDA')
  const chart = page.waitForEvent('popup')
  await click(page, 'Open linked chart')
  const child = await chart
  await expect(child).toHaveTitle(/NVDA/)
  await page.keyboard.press('Alt+k')
  const search = page.getByRole('searchbox', { name: 'Search tools and workspaces' })
  await search.fill('Window manager')
  await search.press('Enter')
  await manager.getByLabel('Chart 1 link').selectOption('1')
  await expect(child).toHaveTitle(/SPY/)
  await expect(view).toHaveTitle(/NVDA/)
  await click(page, 'Close all windows')
  await click(page, 'Keep open')
  await expect(child.locator('.chart-window')).toBeVisible()
  await view.close()
  await expect(manager.getByRole('region', { name: 'Order gadget' })).toHaveCount(0)
  await click(page, 'Close all windows')
  await click(page, 'Confirm close all')
  await expect.poll(() => child.isClosed()).toBe(true)
  await expect(manager.getByRole('region')).toHaveCount(0)
})
test('phone and blocked pop-ups can stage independently without hiding controls', async ({ page }) => {
  await page.evaluate(() => {
    window.open = () => null
  })
  for (const [width, height] of [
    [1400, 900],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    await click(page, 'Workspaces')
    await click(page, 'Order gadget')
    const inline = page.getByRole('dialog', { name: 'Paper order gadget' })
    await expect(inline).toBeVisible()
    await expect(inline.getByRole('button', { name: 'Stage NVDA paper buy at ask' })).toBeInViewport({
      ratio: 1,
    })
    await expect(inline.getByRole('button', { name: 'Ticket', exact: true })).toBeInViewport({
      ratio: 1,
    })
    await inline.getByRole('button', { name: 'Stage NVDA paper buy at ask' }).click()
    await expect(inline.getByLabel('Limit price')).toHaveValue('184.73')
    await inline.getByRole('button', { name: 'Options', exact: true }).click()
    await expect(inline.getByRole('button', { name: 'Buy 185 call at ask' })).toBeInViewport({
      ratio: 0.9,
    })
    await inline.getByRole('button', { name: 'Underlying', exact: true }).click()
    await expect(inline.getByLabel('Limit price')).toHaveValue('184.73')
    expect(await inline.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await page.keyboard.press('Escape')
    await expect(inline).toHaveCount(0)
  }
})
