import { expect, test, type Page } from '@playwright/test'

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Market replay', exact: true })
const button = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true })
const click = (page: Page, name: string) => button(page, name).click()
const header = 'symbol,time,open,high,low,close,volume'
const early = [
  header,
  'QRXX,2026-11-27T17:40:00Z,10,12,9,10,150',
  'QRXX,2026-11-27T17:45:00Z,11,13,8,12,150',
  'QRXX,2026-11-27T17:50:00Z,12,12,10,11,150',
  'QRXX,2026-11-27T18:00:00Z,11,15,5,14.87,150',
  'QRXX,2026-11-30T14:35:00Z,10,12,9,10,150',
].join('\n')
const notional = [
  header,
  'QBZZ,2026-12-14T14:35:00Z,20,20,20,20,150',
  'QBZZ,2026-12-14T14:40:00Z,30,32,28,30,150',
  'QBZZ,2026-12-14T14:45:00Z,60,62,58,60,150',
  'QBZZ,2026-12-14T14:50:00Z,70,72,69,70,150',
].join('\n')
async function open(page: Page, csv?: string) {
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Tools', exact: true }).click()
  await page.getByRole('button', { name: 'Market replay', exact: true }).click()
  if (csv)
    await page
      .getByLabel('Replay CSV file')
      .setInputFiles({ name: 'sample.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  else {
    await page.getByLabel('Replay symbols').fill('AAPL')
    await page.getByRole('button', { name: 'Load replay', exact: true }).click()
  }
  const desk = dialog(page)
  await expect(desk).toBeVisible()
  return desk
}
async function confirm(page: Page, side = 'buy') {
  await click(page, 'Review replay order')
  await expect(button(page, 'Next bar')).toBeDisabled()
  await click(page, 'Confirm replay ' + side)
}
const fits = async (page: Page) =>
  expect(await dialog(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)

test('a normal market replay resolves only the same-day closing bar and recreates pending orders on rewind', async ({
  page,
}) => {
  const desk = await open(page)
  await desk.getByLabel('Replay order type').selectOption('MOC')
  await expect(desk).toContainText('Enter before 15:45')
  await expect(desk).toContainText('Cancel before 15:50')
  await confirm(page)
  const table = desk.getByRole('table', { name: 'Replay orders' })
  await expect(table).toContainText('Working')
  await click(page, 'Go to close for replay order 1')
  await expect(desk.getByLabel('Replay clock')).toContainText('16:00 ET')
  await expect(table).toContainText('Filled')
  await click(page, 'First bar')
  await expect(table).toContainText('Working')
  await click(page, 'Cancel replay order 1')
  await expect(table).toContainText('Canceled')
  await fits(page)
})

test('a short session locks submissions, then cancellation, and ignores intrabar touches on LOC', async ({
  page,
}) => {
  const desk = await open(page, early)
  await desk.getByLabel('Replay order type').selectOption('LOC')
  await desk.getByLabel('Replay limit price').fill('13')
  await expect(desk).toContainText('Enter before 12:45')
  await expect(desk).toContainText('Cancel before 12:50')
  await expect(desk).not.toContainText('14.87')
  await confirm(page)
  await click(page, 'Next bar')
  await expect(desk).toContainText('Submit closing orders before 12:45')
  await expect(button(page, 'Review replay order')).toBeDisabled()
  await expect(button(page, 'Cancel replay order 1')).toBeEnabled()
  await click(page, 'Next bar')
  await expect(button(page, 'Cancel replay order 1')).toHaveCount(0)
  await expect(desk).toContainText('Frozen')
  await click(page, 'Go to close for replay order 1')
  await expect(desk.getByLabel('Replay clock')).toContainText('13:00 ET')
  const table = desk.getByRole('table', { name: 'Replay orders' })
  await expect(table).toContainText('Expired')
  await expect(table).toContainText('Close missed the limit')
  await click(page, 'First bar')
  await expect(desk).not.toContainText('14.87')
  await expect(table).not.toContainText('Expired')
})

test('320px ticket sizes market dollars at execution, displays exact residuals and closes available shares', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const writes: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'GET' || /QBZZ|\/api\/private\//.test(req.url())) writes.push(req.method())
  })
  const desk = await open(page, notional)
  const account = await page.evaluate(() => localStorage.getItem('current.paper.v1.demo'))
  const mode = desk.getByLabel('Replay size in')
  await mode.selectOption('Dollars')
  for (const v of ['0.10', '1e2', '1.001', '-1']) {
    await desk.getByLabel('Replay dollars').fill(v)
    await expect(button(page, 'Review replay order')).toBeDisabled()
  }
  await desk.getByLabel('Replay dollars').fill('50.00')
  await expect(desk).toContainText('Est. 2.5 shares')
  await click(page, 'Review replay order')
  await expect(desk).toContainText('Buy $50.00')
  await fits(page)
  await click(page, 'Confirm replay buy')
  const table = desk.getByRole('table')
  await expect(table).toContainText('Est. 2.5 sh')
  await click(page, 'Next bar')
  await expect(table).toContainText('1.6666 shares')
  await expect(table).toContainText('Remaining $0.002')
  await expect(table).toContainText('$49.998')
  expect(
    await desk.locator('.mr-scroll').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
  await expect(table.locator('.mr-settlement')).toBeVisible()
  await click(page, 'Sell')
  await desk.getByLabel('Replay dollars').fill('10.00')
  await confirm(page, 'sell')
  await click(page, 'Next bar')
  await expect(table).toContainText('0.16666 shares')
  await expect(table).toContainText('Remaining $0.0004')
  await mode.selectOption('All available')
  await expect(desk).toContainText('1.49994 sh')
  await confirm(page, 'sell')
  await click(page, 'Next bar')
  await expect(table).toContainText('1.49994 QBZZ')
  await expect(desk).toContainText('QBZZ · 0 sh')
  await fits(page)
  await click(page, 'Exit replay')
  await click(page, 'End replay and discard trades')
  expect(await page.evaluate(() => localStorage.getItem('current.paper.v1.demo'))).toBe(account)
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain('QBZZ')
  expect(writes).toEqual([])
})

test('landscape ticket discloses rounded notional limits and keeps closing instructions share only', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 })
  const desk = await open(page, notional)
  await desk.getByLabel('Replay order type').selectOption('Limit')
  await desk.getByLabel('Replay size in').selectOption('Dollars')
  await desk.getByLabel('Replay limit price').fill('31')
  await expect(desk).toContainText('2 whole shares · $62.00 at limit')
  await expect(desk.getByLabel('Replay order type').locator('option[value="LOC"]')).toBeDisabled()
  await confirm(page)
  await click(page, 'Next bar')
  await expect(desk.getByRole('table')).toContainText('Over target $10.00')
  await fits(page)
})
