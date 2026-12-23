import { test, expect, type Locator, type Page } from '@playwright/test'
const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const pane = (page: Page, index = 0) => page.locator('.ct-chart').nth(index)
async function appearance(p: Page, index = 0) {
  await button(pane(p, index), 'Chart style').click()
  await button(p, 'Appearance').click()
  await expect(p.locator('.ct-display')).toBeVisible()
}
async function matches(chart: Locator, hex: string) {
  return chart.locator('.ct-chart-plot canvas').evaluateAll((canvases, hex) => {
    const color = Number.parseInt(hex.slice(1), 16)
    let hits = 0
    for (const canvas of canvases as HTMLCanvasElement[]) {
      if (!canvas.width || !canvas.height) continue
      const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data
      if (!data) continue
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 255 && data[i] * 65536 + data[i + 1] * 256 + data[i + 2] === color) hits++
      }
    }
    return hits
  }, hex)
}

test('per-pane appearance changes real candle, volume and grid pixels and restores the Classic defaults independently', async ({
  page,
}) => {
  await page.goto('/demo')
  const first = pane(page),
    second = pane(page, 1)
  await expect(first.locator('.ct-chart-legend')).toContainText('EMA')
  await expect.poll(() => matches(first, '#36dc51')).toBeGreaterThan(0)
  await appearance(page)
  await expect(field(page, 'Up candle color')).toHaveValue('#36dc51')
  await field(page, 'Up candle color').fill('#00eeff')
  await field(page, 'Up volume color').fill('#f848f1')
  await field(page, 'Grid color').fill('#31529a')
  await page.getByRole('combobox', { name: 'Background', exact: true }).selectOption('navy')
  await page.getByRole('combobox', { name: 'Price scale', exact: true }).selectOption('log')
  await page.getByRole('combobox', { name: 'Crosshair', exact: true }).selectOption('ohlc')
  await field(page, 'Expansion (bars)').fill('1001')
  await expect(button(page, 'Apply')).toBeDisabled()
  await field(page, 'Expansion (bars)').fill('10')
  await field(page, 'Top margin (%)').fill('14')
  await field(page, 'Bottom margin (%)').fill('22')
  await field(page, 'Study legends').uncheck()
  await field(page, 'OHLC strip').uncheck()
  await expect(first.locator('.ct-chart-legend')).toBeVisible()
  await button(page, 'Apply').click()
  await expect(first.locator('.ct-chart-legend')).toHaveCount(0)
  await expect(first.locator('.ct-chart-stats')).toHaveCount(0)
  await expect(second.locator('.ct-chart-legend')).toBeVisible()
  for (const hex of ['#00eeff', '#f848f1', '#31529a', '#0b1625'])
    await expect.poll(() => matches(first, hex)).toBeGreaterThan(0)
  expect(await matches(second, '#00eeff')).toBe(0)
  await page.reload()
  await appearance(page)
  await expect(page.getByRole('combobox', { name: 'Price scale', exact: true })).toHaveValue('log')
  await expect(page.getByRole('combobox', { name: 'Crosshair', exact: true })).toHaveValue('ohlc')
  await expect(field(page, 'Expansion (bars)')).toHaveValue('10')
  await expect(field(page, 'Study legends')).not.toBeChecked()
  await field(page, 'Horizontal grid').uncheck()
  await field(page, 'Vertical grid').uncheck()
  await field(page, 'Hollow up candles').check()
  await button(page, 'Apply').click()
  await expect.poll(() => matches(first, '#31529a')).toBe(0)
  await expect.poll(() => matches(first, '#00eeff')).toBeGreaterThan(0)
  await button(first, 'Studies').click()
  await button(page, 'Reset studies').click()
  await page.keyboard.press('Escape')
  await expect(first.locator('.ct-chart-legend')).toHaveCount(0)
  await appearance(page)
  await button(page, 'Reset appearance').click()
  await button(page, 'Apply').click()
  await expect(first.locator('.ct-chart-legend')).toContainText('EMA')
  await expect.poll(() => matches(first, '#36dc51')).toBeGreaterThan(0)
})

test('appearance cancel, logarithmic scale, hidden axes, custom area color and replay remain usable together', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/')
  const first = pane(page)
  await expect(first.locator('.ct-chart-stats time')).toHaveAttribute('datetime', /T/)
  await appearance(page)
  await field(page, 'Price axis').uncheck()
  await page.keyboard.press('Escape')
  await expect(page.locator('.ct-display')).toHaveCount(0)
  await appearance(page)
  await expect(field(page, 'Price axis')).toBeChecked()
  await field(page, 'Price axis').uncheck()
  await field(page, 'Time axis').uncheck()
  await page.getByRole('combobox', { name: 'Price scale', exact: true }).selectOption('log')
  await field(page, 'Last price line').uncheck()
  await field(page, 'Last price label').uncheck()
  await field(page, 'Expansion (bars)').fill('30')
  await field(page, 'Line / area color').fill('#ff8210')
  await button(page, 'Apply').click()
  await button(first, 'Chart style').click()
  await button(page, 'Area').click()
  await expect.poll(() => matches(first, '#ff8210')).toBeGreaterThan(0)
  await button(first, 'Studies').click()
  await field(page, 'MACD').check()
  await page.keyboard.press('Escape')
  await expect(first.locator('.ct-macd-legend')).toBeVisible()
  if (await button(first, 'Expand chart').isVisible()) await button(first, 'Expand chart').click()
  await button(first, 'Bar replay').click()
  const position = first.getByRole('slider', { name: 'Replay position' })
  await expect(position).toBeVisible()
  const start = Number(await position.inputValue())
  const price = first.locator('.ct-chart-plot')
  await price.focus()
  await expect(price).toBeFocused()
  await price.press('Home')
  for (let i = 0; i < 6; i++) await price.press('+')
  const stamp = first.locator('.ct-chart-stats time')
  const prior = await stamp.getAttribute('datetime')
  await price.press('ArrowLeft')
  await expect(position).toHaveValue(String(start - 1))
  await expect(stamp).not.toHaveAttribute('datetime', prior!)
  await expect.poll(() => matches(first, '#ff8210')).toBeGreaterThan(0)
  await price.press('f')
  await expect(first.locator('.ct-chart-stats time')).toHaveAttribute('datetime', /T/)
  expect(errors).toEqual([])
})

test.describe('Touch appearance', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true })
  test('Classic appearance menu fits a 320px touch viewport and commits after rotation', async ({
    page,
  }) => {
    await page.goto('/demo')
    const first = pane(page)
    await button(first, 'Chart style').tap()
    await button(page, 'Appearance').tap()
    const panel = page.locator('.ct-chart-pop')
    expect(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true)
    await field(page, 'Vertical grid').tap()
    await page.setViewportSize({ width: 844, height: 390 })
    await button(page, 'Apply').tap()
    await appearance(page)
    await expect(field(page, 'Vertical grid')).not.toBeChecked()
    await button(page, 'Cancel').tap()
  })
})
