import { test, expect, type Page } from '@playwright/test'
const b = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const click = (p: Page, name: string) => b(p, name).click()
const f = (p: Page, name: string) => p.getByLabel(name, { exact: true })
async function start(p: Page) {
  await p.goto('/demo')
  await click(p, 'Ticket')
  await f(p, 'Quantity').fill('29')
  await f(p, 'Order type').selectOption('limit')
  await f(p, 'Limit price').fill('177.21')
  await f(p, 'Time in force').selectOption('day')
}
async function verify(p: Page) {
  await expect(f(p, 'Quantity')).toHaveValue('29')
  await expect(f(p, 'Order type')).toHaveValue('limit')
  await expect(f(p, 'Limit price')).toHaveValue('177.21')
  await expect(f(p, 'Time in force')).toHaveValue('day')
  await expect(b(p, 'Confirm paper buy')).toHaveCount(0)
}
async function defaults(p: Page) {
  await expect(f(p, 'Quantity')).toHaveValue('10')
  await expect(f(p, 'Order type')).toHaveValue('market')
  await expect(b(p, 'Confirm paper buy')).toHaveCount(0)
}
test('resizing and hiding panels preserve edited inputs but never restore confirmation or private drafts from disk', async ({
  page,
}) => {
  await start(page)
  await click(page, 'Review paper buy · NVDA')
  await expect(b(page, 'Confirm paper buy')).toBeVisible()
  await page.setViewportSize({ width: 320, height: 568 })
  await click(page, 'Show order entry')
  await verify(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await verify(page)
  await b(page, 'Open overview').focus()
  await page.keyboard.press('Alt+Shift+f')
  await click(page, 'Restore panels')
  await verify(page)
  await click(page, 'Scan')
  await expect(page.locator('.dc-root')).toBeVisible()
  await click(page, 'Charts')
  await verify(page)
  expect(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]).includes('177.21')),
  ).toBe(false)
  await page.reload()
  await defaults(page)
})
test('partially edited prices and attached exits survive hiding the same ticket, but changing symbol clears it', async ({
  page,
}) => {
  await start(page)
  await f(page, 'First triggers OCO').check()
  await f(page, 'Exit 1 target').fill('181.20')
  await f(page, 'Exit 1 stop').fill('170.')
  await click(page, 'Hide order entry')
  await click(page, 'Show order entry')
  await verify(page)
  await expect(f(page, 'Exit 1 target')).toHaveValue('181.20')
  await expect(f(page, 'Exit 1 stop')).toHaveValue('170.')
  await click(page, 'Hide order entry')
  await page.locator('.ticker-row[data-symbol=AAPL]').click()
  await page.locator('.ticker-row[data-symbol=NVDA]').click()
  await click(page, 'Show order entry')
  await defaults(page)
  await expect(f(page, 'First triggers OCO')).not.toBeChecked()
})
test('successfully submitted terms and reset paper accounts never restore a hidden draft', async ({
  page,
}) => {
  await start(page)
  await click(page, 'Review paper buy · NVDA')
  await click(page, 'Confirm paper buy')
  await click(page, 'Hide order entry')
  await click(page, 'Show order entry')
  await defaults(page)
  await f(page, 'Quantity').fill('77')
  await click(page, 'Monitor')
  await click(page, 'Reset')
  await click(page, 'Reset paper account')
  await click(page, 'Charts')
  await defaults(page)
})
