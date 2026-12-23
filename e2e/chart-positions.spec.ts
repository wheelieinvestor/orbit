import { expect, test, type Page } from '@playwright/test'
const b = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const first = (p: Page) => p.locator('.ct-chart').first()
const group = (p: Page) => p.getByRole('group', { name: 'NVDA · Paper positions' })
const details = (p: Page) => p.getByRole('dialog', { name: 'NVDA · Paper positions' })
async function select(p: Page, value: string) {
  await first(p).getByRole('button', { name: 'Paper levels and orders' }).click()
  await p.getByLabel('Position pills', { exact: true }).selectOption(value)
  await b(p, 'Close paper levels').click()
}
test('paper position pills opt in one chart, use simulated fills and leave no position data on replay', async ({
  page,
}) => {
  await page.goto('/demo')
  await b(page, 'Ticket').click()
  await b(page, 'Review paper buy · NVDA').click()
  await b(page, 'Confirm paper buy').click()
  await expect(group(page)).toHaveCount(0)
  await select(page, 'all')
  await expect(group(page)).toHaveCount(1)
  const item = b(page, 'Inspect 10 paper shares of NVDA')
  await expect(item).toContainText('+10 sh @ 184.73')
  await item.click()
  await expect(details(page)).toContainText('10 shares · 10 available')
  await expect(details(page)).toContainText('−$0.10')
  await page.keyboard.press('Escape')
  await expect(item).toBeFocused()
  await page.setViewportSize({ width: 320, height: 568 })
  await expect(first(page).locator('.ct-chart-plot')).toBeVisible()
  await first(page).getByRole('button', { name: 'Chart style', exact: true }).click()
  await page.locator('.ct-chart-pop').getByRole('button', { name: 'Full screen', exact: true }).click()
  await first(page).getByRole('button', { name: 'Bar replay', exact: true }).click()
  await expect(page.getByLabel('Replay position', { exact: true })).toBeVisible()
  await expect(group(page)).toHaveCount(0)
})
test('closing an option on the main desk invalidates the open lot in a separate chart without changing its symbol', async ({
  page,
}) => {
  await page.goto('/demo')
  await b(page, 'Chart layout').click()
  const child = page.waitForEvent('popup')
  await page.getByText('Open linked chart', { exact: true }).click()
  const view = await child
  await b(view, 'Pin NVDA').click()
  await select(view, 'options')
  await expect(group(view)).toContainText('No open options')
  await b(page, 'Options').click()
  await b(page, 'Buy 185 call at ask').click()
  await b(page, 'Paper & test').click()
  await b(page, 'Review paper spread').click()
  await b(page, 'Confirm paper open').click()
  const leg = view.getByRole('button', { name: /Inspect NVDA paper lot 1/ })
  await expect(leg).toContainText('185.00C')
  await view.setViewportSize({ width: 320, height: 568 })
  await leg.click()
  await expect(details(view)).toContainText('Entry premium')
  await expect(details(view)).toContainText('$140.00')
  await expect(details(page)).toHaveCount(0)
  for (const [width, height] of [
    [320, 568],
    [844, 390],
  ]) {
    await view.setViewportSize({ width, height })
    expect(await details(view).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  }
  await b(page, 'Review close').click()
  await b(page, 'Confirm paper close').click()
  await expect(details(view)).toContainText('The selected lot is no longer open.')
  await expect(details(view)).not.toContainText('Entry premium')
  await view.keyboard.press('Escape')
  await expect(group(view)).toContainText('No open options')
  await b(view, 'Hide paper position pills').click()
  await expect(group(view)).toHaveCount(0)
  await view.close()
})
