import { test, expect, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const file = (page: Page, text: Buffer) =>
  page
    .getByLabel('Orbit JSON file')
    .setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: text })
async function open(page: Page) {
  await expect(page.locator('.terminal .topbar')).toBeVisible()
  await page.keyboard.press('Alt+k')
  const box = page.getByRole('searchbox', { name: 'Search tools and workspaces' })
  await box.fill('Shared Items')
  await box.press('Enter')
  await expect(page.getByRole('region', { name: 'Shared Items' })).toBeVisible()
}
test('shared lists are previewed locally, imported under a new name, filtered and removed without changing the saved list', async ({
  page,
}) => {
  await page.goto('/demo')
  await open(page)
  const history = page.locator('.transfer-row')
  const desk = page.getByRole('region', { name: 'Shared Items' })
  await desk.getByRole('button', { name: 'Watchlist', exact: true }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'Download JSON').click(),
  ])
  const chunks: Buffer[] = []
  for await (const chunk of await download.createReadStream()) chunks.push(chunk)
  const bytes = Buffer.concat(chunks)
  expect(Object.keys(JSON.parse(bytes.toString()))).toEqual(['format', 'version', 'watchlist'])
  expect(JSON.parse(bytes.toString()).watchlist.name).toBe('Leaders')
  await expect(history).toHaveCount(1)
  await file(page, bytes)
  await expect(button(page, 'Add watchlist')).toBeDisabled()
  await expect(history).toHaveCount(1)
  await page.getByLabel('New list name').fill('Top stocks')
  await button(page, 'Add watchlist').click()
  await expect(history).toHaveCount(2)
  await expect(history.first()).toContainText('Top stocks')
  await page.getByLabel('Direction', { exact: true }).selectOption('Imported')
  await expect(history).toHaveCount(1)
  await page.getByLabel('Transfer date').fill('2000-01-01')
  await expect(history).toHaveCount(0)
  await button(page, 'Reset filters').click()
  await page.reload()
  await open(page)
  await expect(history).toHaveCount(2)
  await history.first().getByRole('button').first().click()
  await expect(button(page, 'Add watchlist')).toBeDisabled()
  await history.first().getByRole('button').last().click()
  await expect(history).toHaveCount(1)
  await button(page, 'Clear history').click()
  await button(page, 'Confirm clear').click()
  await expect(history).toHaveCount(0)
  await expect(page.getByLabel('Watchlist to share')).toHaveValue('Top stocks')
})
test('untrusted documents cannot leak data in errors, pull symbols, change state or leave receipts', async ({
  page,
}) => {
  await page.goto('/demo')
  await open(page)
  const suspicious: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('STRANGE')) suspicious.push(request.url())
  })
  const format = 'orbit.watchlist'
  const valid = { format, version: 1, watchlist: { name: 'New group', symbols: ['STRANGE'] } }
  for (const buffer of [
    Buffer.from([0xc3, 0x28]),
    Buffer.alloc(65537),
    Buffer.from(JSON.stringify({ ...valid, token: 'DO-NOT-ECHO' })),
    Buffer.from('{}'),
  ]) {
    await file(page, buffer)
    await expect(page.locator('.transfer-error')).toBeVisible()
    await expect(page.locator('.transfer-error')).not.toContainText('DO-NOT-ECHO')
    await expect(page.getByRole('region', { name: 'Review file' })).toHaveCount(0)
  }
  await file(page, Buffer.from(JSON.stringify(valid)))
  await expect(button(page, 'Add watchlist')).toBeEnabled()
  await button(page, 'Cancel').click()
  await expect(page.locator('.transfer-row')).toHaveCount(0)
  expect(suspicious).toEqual([])
})
test('settings exports appear in the same library and workspace replacement is explicit', async ({
  page,
}) => {
  await page.goto('/demo')
  await button(page, 'Workspace settings').click()
  await Promise.all([page.waitForEvent('download'), button(page, 'Export JSON').click()])
  await page.keyboard.press('Escape')
  await open(page)
  const history = page.locator('.transfer-row')
  await expect(history).toHaveCount(1)
  await history.first().getByRole('button').first().click()
  const preview = page.getByRole('region', { name: 'Review file' })
  await expect(preview).toContainText('Applying replaces')
  await button(page, 'Replace workspace').click()
  await expect(history).toHaveCount(2)
  await page
    .getByRole('region', { name: 'Shared Items' })
    .getByRole('button', { name: 'Chart settings', exact: true })
    .click()
  await expect(preview).toContainText('all four chart slots')
  await Promise.all([page.waitForEvent('download'), button(page, 'Download JSON').click()])
  await history.first().getByRole('button').first().click()
  await button(page, 'Apply chart settings').click()
  await expect(history).toHaveCount(4)
})
test('mobile file review and transfer controls fit a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/demo')
  await open(page)
  const desk = page.getByRole('region', { name: 'Shared Items' })
  for (const name of ['Workspace', 'Watchlist', 'Chart settings']) {
    await desk.getByRole('button', { name, exact: true }).click()
    await expect(button(page, 'Download JSON')).toBeEnabled()
    expect(await desk.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await button(page, 'Cancel').click()
  }
})

test('a saved stock search moves to a separate desk without starting alerts or replacing current filters', async ({
  page,
  browser,
}) => {
  await page.goto('/demo')
  await button(page, 'Scan').click()
  await page.getByLabel('Symbol universe').selectOption('Leaders')
  await page.getByLabel('Find symbol or name').fill('AAPL')
  await button(page, 'Save scan').click()
  await page.getByLabel('Scan name').fill('Apple stock')
  await button(page, 'Save').click()
  await open(page)
  await button(page, 'Saved scan').click()
  const review = page.getByRole('region', { name: 'Review file' })
  await expect(review).toContainText('AAPL')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    button(page, 'Download JSON').click(),
  ])
  const chunks: Buffer[] = []
  for await (const chunk of await download.createReadStream()) chunks.push(chunk)
  const bytes = Buffer.concat(chunks),
    raw = JSON.parse(bytes.toString())
  expect(raw.scan.tool).toBe('Stock Hacker')
  expect(Object.keys(raw.scan).sort()).toEqual(['name', 'query', 'sort', 'tool'])
  const other = await browser.newPage()
  try {
    await other.goto(page.url())
    await button(other, 'Scan').click()
    await other.getByLabel('Find symbol or name').fill('NVDA')
    await other.getByLabel('Find symbol or name').blur()
    await open(other)
    await file(other, bytes)
    await button(other, 'Add saved scan').click()
    await expect(other.locator('.transfer-status')).toContainText('Apple stock')
    await file(other, bytes)
    await expect(button(other, 'Add saved scan')).toBeDisabled()
    await button(other, 'Cancel').click()
    await button(other, 'Scan').click()
    await expect(other.getByLabel('Find symbol or name')).toHaveValue('NVDA')
    await other.getByLabel('Load scan').selectOption('saved:Apple stock')
    await expect(other.getByLabel('Symbol universe')).toHaveValue('Leaders')
    await expect(other.getByLabel('Find symbol or name')).toHaveValue('AAPL')
  } finally {
    await other.close()
  }
})

for (const mode of ['Option Hacker', 'Spread Hacker']) {
  test(mode + ' files bind named lists on small screens and never run silently', async ({ page }) => {
    const unsafe: string[] = []
    page.on('request', (r) => {
      if (
        r.method() !== 'GET' ||
        /chain|expirations|orders|portfolio/.test(
          new URL(r.url()).pathname.replace(/^\/assets\/.*$/, ''),
        )
      )
        unsafe.push(r.method())
    })
    const scan = {
      tool: mode,
      name: 'Filtered search',
      setup: {
        family: mode === 'Option Hacker' ? 'Single' : 'Vertical',
        scope: 'list:Retired',
        custom: '',
        date: '',
        minDte: '0',
        maxDte: '90',
        selection: '1',
        steps: 1,
        body: 2,
        filter: {
          side: 'all',
          cash: 'all',
          money: 'all',
          text: '',
          limits: { volume: '400' },
          rules: [],
        },
        sort: { field: 'volume', desc: true },
      },
    }
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto('/demo')
    await open(page)
    await file(page, Buffer.from(JSON.stringify({ format: 'orbit.scan', version: 1, scan })))
    await expect(button(page, 'Add saved scan')).toBeDisabled()
    await expect(page.getByRole('region', { name: 'Review file' })).toContainText('400')
    await page.getByLabel('Local watchlist for Retired').selectOption('Leaders')
    expect(
      await page.locator('.transfers').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1)
    await button(page, 'Add saved scan').click()
    await expect(page.locator('.transfer-status')).toContainText('Filtered search')
    await page.setViewportSize({ width: 1360, height: 820 })
    await button(page, 'Scan').click()
    await button(page, mode).click()
    await page.getByLabel('Load derivative search').selectOption('Filtered search')
    await expect(page.getByLabel('Scan universe')).toHaveValue('list:Leaders')
    await expect(button(page, 'Run scan')).toBeEnabled()
    expect(unsafe).toEqual([])
  })
}
