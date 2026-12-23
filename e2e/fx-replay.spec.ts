import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const price = (p: Page) => p.getByRole('region', { name: 'Replay price chart' })
const plot = (p: Page) => p.getByRole('slider', { name: 'Inspect replay prices' })
const report = (p: Page) => p.getByRole('dialog', { name: 'FX report', exact: true })
const priceType = (p: Page) => price(p).getByLabel('Price type')
const volume = (p: Page) => price(p).getByLabel('Reported volume')
const day1 = '2026-12-17',
  day2 = '2026-12-18'
const at = Date.parse(day1 + 'T23:59:59.999Z')
const fixture = {
  label: 'Exchange test',
  step: 1,
  multiplier: 2,
  ticks: [99, 103, 97, 94].map((price, i) => ({
    time: at + i,
    venue: 'SIM',
    bids: [[price, 45]],
    asks: [[price + 1, 90]],
    trade: i === 1 ? [107, 8] : i === 3 ? [709, 170] : null,
  })),
  fills: [{ qty: 5000, realized: 987654 }],
}

async function open(page: Page, view: 'Forex Trader' | 'Futures Trader' = 'Forex Trader') {
  const unexpected: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' || /\/api\/(private|stream|orders)/.test(r.url()))
      unexpected.push(r.method() + ' ' + new URL(r.url()).pathname)
  })
  page.on('websocket', () => unexpected.push('socket'))
  await page.goto('/demo')
  await button(page, 'Trade').click()
  await button(page, view).click()
  await expect(plot(page)).toHaveAttribute('aria-valuemax', '31')
  return unexpected
}

async function load(page: Page) {
  await page.getByLabel('Import depth JSON').setInputFiles({
    name: 'sample.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  })
  await expect(page.getByLabel('Replay instrument')).toHaveValue('File · Exchange test')
  await expect(plot(page)).toHaveAttribute('aria-valuemax', '1')
}
async function save(page: Page, label: string) {
  if (process.env.LANE_DIR)
    await page.screenshot({ path: process.env.LANE_DIR + '/fx-replay-' + label + '.jpg', quality: 76 })
}
async function fill(page: Page, side: 'Buy' | 'Sell', units: number) {
  const desk = page.locator('.rp-desk')
  await desk.getByRole('button', { name: side, exact: true }).click()
  await desk.getByLabel('Units', { exact: true }).fill(String(units))
  await button(page, 'Review simulation').click()
  await expect(button(page, 'Next tick')).toBeDisabled()
  await expect(button(page, 'FX report')).toBeDisabled()
  await button(page, 'Confirm simulation').click()
}

test('currency chart offers observed prices, a half-tick midpoint, and FX volume only on Last', async ({
  page,
}) => {
  const unexpected = await open(page)
  await expect(priceType(page)).toHaveValue('Last')
  await expect(price(page).locator('.rp-volume')).toHaveCount(31)
  await save(page, 'desktop')
  await price(page).getByLabel('Replay chart window').selectOption('30')
  await plot(page).press('Home')
  await expect(plot(page)).toHaveAttribute('aria-valuenow', '2')
  await expect(page.locator('.rp-desk')).toContainText('31/480')
  await plot(page).press('ArrowRight')
  await expect(plot(page)).toHaveAttribute('aria-valuenow', '3')
  await plot(page).press('End')
  await expect(plot(page)).toHaveAttribute('aria-valuenow', '31')
  await load(page)
  await expect(price(page)).toContainText('No prints in view')
  await expect(price(page)).not.toContainText(day2)
  await expect(price(page).locator('.rp-volume')).toHaveCount(0)
  for (const [type, value] of [
    ['Bid', '99'],
    ['Ask', '100'],
    ['Mark', '99.5'],
  ]) {
    await priceType(page).selectOption(type)
    await expect(plot(page)).toHaveAttribute('aria-valuetext', new RegExp(type + ' ' + value + '$'))
    await expect(volume(page)).toBeDisabled()
    await expect(volume(page)).not.toBeChecked()
  }
  await button(page, 'FX report').click()
  await expect(report(page)).toContainText('No simulated FX fills')
  await expect(report(page).getByLabel('End date')).toHaveAttribute('max', day1)
  await expect(button(page, 'Download CSV')).toBeDisabled()
  await page.keyboard.press('Escape')
  await button(page, 'Next tick').click()
  await priceType(page).selectOption('Spread')
  await expect(price(page)).toContainText('Bid 103 · Ask 104 · Last 107')
  await expect(price(page)).toContainText('33% bid depth')
  await priceType(page).selectOption('Last')
  await expect(volume(page)).toBeChecked()
  await expect(price(page).locator('.rp-volume')).toHaveCount(1)
  await page.getByLabel('Min size', { exact: true }).fill('99')
  await expect(plot(page)).toHaveAttribute('aria-valuetext', /Last 107 · Volume 8/)
  await button(page, 'Next tick').click()
  await expect(plot(page)).toHaveAttribute('aria-valuetext', /No print · Volume —/)
  await expect(price(page)).not.toContainText('709')
  await expect(price(page).locator('.rp-volume')).toHaveCount(1)
  await button(page, 'Reset replay').click()
  await expect(plot(page)).toHaveAttribute('aria-valuemax', '1')
  await expect(price(page)).not.toContainText('107')
  expect(unexpected).toEqual([])
})

test('FX reports use local fills only, include realized exits across UTC midnight and export filtered rows', async ({
  page,
}) => {
  const unexpected = await open(page)
  await load(page)
  await fill(page, 'Buy', 5)
  await button(page, 'Next tick').click()
  await fill(page, 'Sell', 2)
  await button(page, 'Next tick').click()
  await plot(page).press('Home')
  await fill(page, 'Sell', 4)
  await button(page, 'Flatten simulation').click()
  await button(page, 'FX report').click()
  const modal = report(page)
  const rows = modal.getByRole('table', { name: 'Simulated FX fills' }).locator('tbody tr')
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(2)).toContainText('97')
  await expect(modal).toContainText('P/L in Tape units')
  await expect(modal).not.toContainText('987654')
  await expect(modal.locator('.tw-stats')).toContainText('−8.00')
  await save(page, 'detail')
  await button(page, 'Replay day').click()
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toContainText('12.00')
  const pull = async () => {
    const download = page.waitForEvent('download')
    await button(page, 'Download CSV').click()
    const file = await download
    return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') }
  }
  const csv = await pull()
  expect(csv.name).toBe('orbit-replay-fx-fills-' + day2 + '-' + day2 + '.csv')
  expect(csv.text.trimEnd().split('\r\n')).toHaveLength(4)
  expect(csv.text).toContain(',3,2026-12-18T00:00:00.001Z,Sell,4,97,Market,3,-1,-18')
  expect(csv.text).not.toContain(day1)
  expect(csv.text).not.toContain('987654')
  await modal.getByLabel('Report type').selectOption('Daily P/L')
  const days = modal.getByRole('table', { name: 'Daily realized FX P/L' }).locator('tbody tr')
  await expect(days).toHaveCount(1)
  expect((await pull()).text).toContain(',2026-12-18,3,1,6,6,0,-8,-8')
  await modal.getByLabel('End date').fill(day1)
  await expect(modal.getByRole('alert')).toContainText('Start date')
  await expect(button(page, 'Download CSV')).toBeDisabled()
  await button(page, 'All dates').click()
  await expect(days).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(button(page, 'FX report')).toBeFocused()
  page.once('dialog', (d) => d.accept())
  await button(page, 'Reset replay').click()
  await button(page, 'FX report').click()
  await expect(modal).toContainText('No simulated FX fills')
  await page.keyboard.press('Escape')
  await button(page, 'Monitor').click()
  await expect(button(page, 'Orders 0')).toBeVisible()
  await expect(button(page, 'Positions 0')).toBeVisible()
  expect(unexpected).toEqual([])
})

test('futures chart separates quote prices and actual print sizes without exposing a currency report', async ({
  page,
}) => {
  const unexpected = await open(page, 'Futures Trader')
  await expect(button(page, 'FX report')).toHaveCount(0)
  await load(page)
  await priceType(page).selectOption('Bid')
  await button(page, 'Next tick').click()
  await expect(plot(page)).toHaveAttribute('aria-valuetext', /Bid 103 · Volume 8/)
  await expect(price(page).locator('.rp-volume')).toHaveCount(1)
  await volume(page).uncheck()
  await expect(price(page).locator('.rp-volume')).toHaveCount(0)
  await button(page, 'Hide price chart').click()
  await expect(plot(page)).toHaveCount(0)
  await button(page, 'Show price chart').click()
  await expect(plot(page)).toHaveAttribute('aria-valuemax', '2')
  await expect(priceType(page)).toHaveValue('Bid')
  await expect(volume(page)).not.toBeChecked()
  await page.getByLabel('Replay instrument').selectOption('EUR/USD · per euro')
  await expect(button(page, 'FX report')).toBeVisible()
  await page.getByLabel('Replay instrument').selectOption('Index future')
  await expect(button(page, 'FX report')).toHaveCount(0)
  expect(unexpected).toEqual([])
})

test('a deferred file read respects new fills and never replaces a later instrument choice', async ({
  page,
}) => {
  const unexpected = await open(page)
  const picker = page.getByLabel('Import depth JSON')
  const instrument = page.getByLabel('Replay instrument')
  await instrument.press('Tab')
  await expect(picker).toBeFocused()
  await page.evaluate(() => {
    const read = File.prototype.text
    File.prototype.text = async function () {
      const text = await read.call(this)
      if (this.name === 'slow.json')
        await new Promise<void>((resolve) => {
          window.addEventListener('finish-reading', () => resolve(), { once: true })
          document.body.dataset.reading = 'yes'
        })
      return text
    }
  })
  async function startRead() {
    await picker.setInputFiles({
      name: 'slow.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(fixture)),
    })
    await expect(page.locator('body')).toHaveAttribute('data-reading', 'yes')
  }
  const finish = () =>
    page.evaluate(async () => {
      delete document.body.dataset.reading
      window.dispatchEvent(new Event('finish-reading'))
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    })
  const prompts: string[] = []
  page.on('dialog', async (d) => {
    prompts.push(d.message())
    await d.dismiss()
  })
  await startRead()
  await fill(page, 'Buy', 4)
  await finish()
  expect(prompts).toEqual(['Reset this simulated position, orders and history to switch replays?'])
  await expect(instrument).toHaveValue('EUR/USD · per euro')
  await button(page, 'FX report').click()
  await expect(report(page).getByRole('table').locator('tbody tr')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await button(page, 'Futures Trader').click()
  await startRead()
  await instrument.selectOption('EUR/USD · per euro')
  await finish()
  await expect(instrument).toHaveValue('EUR/USD · per euro')
  expect(prompts).toHaveLength(1)
  expect(unexpected).toEqual([])
})

test('short phones keep the price controls, report filters and fills within the visible width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const unexpected = await open(page)
  const fits = (selector: string) =>
    page.locator(selector).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
  expect(await fits('.rp-desk')).toBe(true)
  await priceType(page).selectOption('Mark')
  await price(page).scrollIntoViewIfNeeded()
  await save(page, 'price-320')
  await fill(page, 'Buy', 1)
  await button(page, 'Flatten simulation').click()
  await button(page, 'FX report').click()
  const modal = report(page)
  await expect(modal).toContainText('P/L in USD')
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await expect(modal).toBeVisible()
    for (const selector of ['dialog.modal', '.rp-fx', '.rp-filters'])
      expect(await fits(selector), selector).toBe(true)
    if (width < 680) expect(await fits('.rp-fx .tw-scroll')).toBe(true)
    await expect(modal.getByRole('table').locator('tbody tr')).toHaveCount(2)
    await save(page, 'report-' + width)
    await modal.getByLabel('Report type').selectOption('Daily P/L')
    await expect(modal.getByRole('table').locator('tbody tr')).toHaveCount(1)
    await modal.getByLabel('Report type').selectOption('Fill detail')
  }
  await page.keyboard.press('Escape')
  await expect(button(page, 'FX report')).toBeFocused()
  expect(unexpected).toEqual([])
})
