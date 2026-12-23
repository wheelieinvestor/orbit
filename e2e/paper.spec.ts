import { expect, test, type Page } from '@playwright/test'
const choose = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click()
test('simulated funds, limits and fills reconcile across reload without any write request', async ({
  page,
}) => {
  const unsafe: string[] = []
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (
      url.protocol !== 'data:' &&
      (url.hostname !== '127.0.0.1' ||
        r.method() !== 'GET' ||
        /\/api\/(portfolio|orders?|transfer)/.test(url.pathname))
    )
      unsafe.push(url.pathname)
  })
  await page.goto('/')
  await page.getByLabel('Quantity', { exact: true }).fill('10')
  await choose(page, 'Review paper buy · NVDA')
  await expect(page.getByRole('dialog')).toContainText('$1,847.30')
  await choose(page, 'Confirm paper buy')
  await expect(page.locator('.ticket-foot')).toContainText('10 sh')
  await choose(page, 'Sell')
  await page.getByLabel('Order type').selectOption('limit')
  await page.getByLabel('Limit price').fill('225.7215')
  await choose(page, 'Review paper sell · NVDA')
  await expect(page.getByRole('dialog')).toContainText('$225.7215')
  await choose(page, 'Confirm paper sell')
  await choose(page, '1 working')
  const orders = page.locator('.monitor .ledger')
  await expect(orders).toContainText('working')
  await expect(orders).toContainText('225.7215')
  await page.reload()
  await expect(page.locator('.monitor .totals')).toContainText('$98,152.70')
  await page.locator('.monitor .ledger-tabs').getByText('Orders', { exact: false }).click()
  await choose(page, 'Cancel')
  await expect(orders).toContainText('canceled')
  await choose(page, 'Order entry')
  await choose(page, 'Sell')
  await choose(page, 'Review paper sell · NVDA')
  await choose(page, 'Confirm paper sell')
  await choose(page, 'Monitor')
  await expect(page.locator('.monitor')).toContainText('No open paper positions')
  await expect(page.locator('.monitor .totals')).toContainText('$99,999.80')
  await expect(page.locator('.monitor .totals')).toContainText('−$0.20')
  expect(unsafe).toEqual([])
})

test('two windows cannot write to the same simulation at once and ownership transfers on close', async ({
  page,
  context,
}) => {
  await page.goto('/')
  await expect(page.locator('.review-order')).toBeEnabled()
  const second = await context.newPage()
  await second.goto('/')
  await expect(second.locator('.ticket-hint')).toContainText('Another tab')
  await expect(second.locator('.review-order')).toBeDisabled()
  await choose(page, 'Review paper buy · NVDA')
  await choose(page, 'Confirm paper buy')
  await expect(second.locator('.ticket-foot')).toContainText('10 sh')
  await page.close()
  await expect(second.locator('.review-order')).toBeEnabled()
  await expect(second.locator('.ticket-foot')).toContainText('10 sh')
})

test('damaged records lock the ticket and are not overwritten on page load', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.setItem('current.paper.v1.demo', '{"invalid"'))
  await page.reload()
  await expect(page.locator('.ticket-hint')).toContainText('could not be verified')
  await expect(page.locator('.review-order')).toBeDisabled()
  expect(await page.evaluate(() => localStorage.getItem('current.paper.v1.demo'))).toBe('{"invalid"')
  await choose(page, 'Monitor')
  await choose(page, 'Reset')
  await page.locator('dialog button.danger').click()
  await choose(page, 'Charts')
  await expect(page.locator('.review-order')).toBeEnabled()
  await expect(page.locator('.ticket-sum')).toContainText('$100,000.00')
})
