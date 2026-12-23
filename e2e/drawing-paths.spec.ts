import { expect, test, type Locator, type Page } from '@playwright/test'

const errors = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(6000)
  const log: string[] = []
  errors.set(page, log)
  page.on('pageerror', (err) => log.push(err.message))
  page.on('request', (req) => {
    const target = new URL(req.url())
    if (
      target.protocol.startsWith('http') &&
      (target.hostname !== '127.0.0.1' || req.method() !== 'GET')
    )
      log.push(req.method() + ' ' + target.pathname)
  })
  await page.goto('/demo')
})
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]))

const chart = (p: Page) => p.locator('.ct-chart').first()
const panel = (p: Page) => p.locator('.ct-chart-pop')
const plot = (p: Page) => chart(p).locator('.ct-chart-plot')
const button = (el: Locator | Page, name: string) => el.getByRole('button', { name, exact: true })
const press = (p: Page, name: string) => button(panel(p), name).click()
const control = (p: Page, name: string) => button(chart(p), name).click()
const field = (p: Page, name: string) => panel(p).getByLabel(name, { exact: true })
async function open(p: Page, name?: string) {
  await control(p, 'Drawings')
  if (name) await press(p, name)
}
async function edit(p: Page, name: string) {
  await open(p, 'Manage drawings')
  await press(p, 'Edit ' + name)
}
async function place(p: Page, x: number, y: number, touch = false) {
  const box = (await plot(p).boundingBox())!
  const position = { x: Math.floor(box.width * x), y: Math.floor(box.height * y) }
  if (touch) await plot(p).tap({ position })
  else await plot(p).click({ position })
}
async function paint(p: Page) {
  await field(p, 'Drawing color').fill('#25f149')
  await field(p, 'Drawing width').selectOption('3')
  const labels = field(p, 'Level labels')
  if (await labels.count()) await labels.selectOption('off')
  await press(p, 'Apply changes')
  await press(p, 'Done')
}

// Pick a real, solid pixel away from handles, the dashed construction line,
// legend and axes. Rendering a menu or saving a record alone cannot pass.
async function ink(p: Page, avoidGuide: boolean) {
  return plot(p).evaluate((el, avoidGuide) => {
    const bounds = el.getBoundingClientRect()
    const x1 = bounds.width * 0.2,
      y1 = bounds.height * 0.6
    const x2 = bounds.width * 0.46,
      y2 = bounds.height * 0.31
    let count = 0,
      best: { x: number; y: number } | null = null,
      distance = Infinity
    for (const canvas of el.querySelectorAll('canvas')) {
      const box = canvas.getBoundingClientRect()
      const { width, height } = canvas
      if (width < 150 || height < 75) continue
      const data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] !== 37 || data[i + 1] !== 241 || data[i + 2] !== 73 || data[i + 3] !== 255) continue
        count++
        const x = box.left - bounds.left + (((i / 4) % width) * box.width) / width
        const y = box.top - bounds.top + (Math.floor(i / 4 / width) * box.height) / height
        if (y < 54 || y > box.height * 0.75 || x < 14 || x > box.width - 14) continue
        if (Math.min(Math.hypot(x - x1, y - y1), Math.hypot(x - x2, y - y2)) < 30) continue
        if (
          avoidGuide &&
          Math.abs((x - x1) * (y2 - y1) - (y - y1) * (x2 - x1)) / Math.hypot(x2 - x1, y2 - y1) < 18
        )
          continue
        const d = Math.hypot(x - bounds.width * 0.52, y - bounds.height * 0.46)
        if (d < distance) {
          best = { x: Math.round(x), y: Math.round(y) }
          distance = d
        }
      }
    }
    return { count, best }
  }, avoidGuide)
}
const cases = [
  ['Quadrant lines', 'percent'],
  ['Fibonacci arcs', 'log'],
  ['Fibonacci fans', 'linear'],
  ['Fibonacci spiral', 'percent'],
  ['Fibonacci time series', 'log'],
  ['Regression line', 'log'],
  ['Gann fans', 'log'],
] as const

for (const [name, scale] of cases)
  test(
    name + ' draws and edits at a painted pixel on an inverted ' + scale + ' chart',
    async ({ page }) => {
      await control(page, 'Full screen')
      await control(page, 'Chart style')
      await press(page, 'Appearance')
      await panel(page).getByRole('combobox', { name: 'Price scale', exact: true }).selectOption(scale)
      await field(page, 'Invert price scale').check()
      await press(page, 'Apply')
      await open(page)
      await field(page, 'Find a drawing').fill(name.split(' ').at(-1)!)
      await press(page, name)
      const reversed =
        name === 'Fibonacci fans' || name === 'Regression line' || name === 'Fibonacci time series'
      await place(page, reversed ? 0.46 : 0.2, reversed ? 0.31 : 0.6)
      await place(page, reversed ? 0.2 : 0.46, reversed ? 0.6 : 0.31)
      await expect(chart(page).locator('.ct-chart-prompt')).toHaveCount(0)
      await edit(page, name + ' 1')
      await expect(field(page, 'Drawing alert line')).toHaveCount(0)
      await expect(button(panel(page), 'Check prior crossings')).toHaveCount(0)
      if (name === 'Gann fans') {
        await field(page, 'Time units').fill('0')
        await expect(button(panel(page), 'Apply changes')).toBeDisabled()
        await field(page, 'Time units').fill('3')
        await field(page, 'Price units').fill('7')
      }
      if (name === 'Regression line') {
        await field(page, 'Length in bars').fill('1')
        await expect(button(panel(page), 'Apply changes')).toBeDisabled()
        await field(page, 'Length in bars').fill('18')
        await field(page, 'Extend left').check()
        await field(page, 'Extend right').check()
        await expect(panel(page).locator('.ct-path-summary')).toContainText('18 bars')
      }
      if (name === 'Fibonacci spiral') {
        await field(page, 'Turns').fill('0')
        await expect(button(panel(page), 'Apply changes')).toBeDisabled()
        await field(page, 'Turns').fill('3')
        await panel(page).getByRole('combobox', { name: 'Rotation', exact: true }).selectOption('ccw')
        await panel(page)
          .getByRole('combobox', { name: 'Radius growth', exact: true })
          .selectOption('custom')
        await field(page, 'Multiplier').fill('1.2')
      }
      await paint(page)
      const skip = name === 'Fibonacci arcs' || name === 'Fibonacci spiral' || name === 'Quadrant lines'
      await expect.poll(async () => (await ink(page, skip)).best).not.toBeNull()
      const pixels = await ink(page, skip)
      expect(pixels.count).toBeGreaterThan(90)
      await plot(page).click({ button: 'right', position: pixels.best! })
      await expect(panel(page)).toContainText(name + ' 1')
      await expect(button(panel(page), 'Create drawing alert')).toHaveCount(0)
      await press(page, 'Edit drawing')
      await expect(field(page, 'Drawing color')).toHaveValue('#25f149')
      await press(page, 'Move second')
      await place(page, 0.33, 0.5)
      await expect(chart(page).locator('.ct-chart-prompt')).toHaveCount(0)
      await page.reload()
      await edit(page, name + ' 1')
      await expect(field(page, 'Drawing width')).toHaveValue('3')
      if (name === 'Fibonacci spiral')
        await expect(panel(page).getByRole('combobox', { name: 'Rotation', exact: true })).toHaveValue(
          'ccw',
        )
      if (name === 'Gann fans') await expect(field(page, 'Time units')).toHaveValue('3')
      await press(page, 'Done')
      // A reloaded tile shows a shorter interval than the full-screen view.
      // Bring both anchor bars back before checking the restored geometry.
      await plot(page).press('f')
      await expect.poll(async () => (await ink(page, false)).count).toBeGreaterThan(0)
      await expect(button(page, 'Orders 0')).toBeVisible()
    },
  )

async function screenshot(p: Page, name: string) {
  if (process.env.LANE_DIR)
    await p.screenshot({ path: process.env.LANE_DIR + '/drawing-' + name + '.jpg', quality: 82 })
}
test('drawing files restore a distinct set after review without text or alert identities', async ({
  page,
}) => {
  await control(page, 'Full screen')
  await open(page, 'Fibonacci arcs')
  await place(page, 0.2, 0.6)
  await place(page, 0.46, 0.31)
  await edit(page, 'Fibonacci arcs 1')
  await field(page, 'Drawing label').fill('Do not include')
  await field(page, 'Curve coefficient').fill('0.618')
  await expect(button(panel(page), 'Apply changes')).toBeDisabled()
  await field(page, 'Curve coefficient').fill('0.41')
  await field(page, 'Curve color').fill('#25f149')
  await field(page, 'Curve width').selectOption('3')
  await press(page, 'Add curve')
  await expect(field(page, 'Selected curve').locator('option')).toHaveCount(4)
  await press(page, 'Hide curve')
  await press(page, 'Apply changes')
  await press(page, 'Done')
  await expect.poll(async () => (await ink(page, true)).count).toBeGreaterThan(60)
  await open(page, 'Drawing sets')
  await panel(page).getByText('Drawing file', { exact: true }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), press(page, 'Download drawings')])
  const chunks: Buffer[] = []
  for await (const bytes of await download.createReadStream()) chunks.push(bytes)
  const body = Buffer.concat(chunks)
  expect(body.toString()).not.toMatch(/Do not include|drawingId|alertId|account|watchlist/)
  const load = (buffer: Buffer) =>
    field(page, 'Drawing JSON file').setInputFiles({
      name: 'drawing.json',
      mimeType: 'application/json',
      buffer,
    })
  await load(Buffer.from(body.toString().replace('NVDA', 'AAPL')))
  await expect(panel(page).getByRole('alert')).toContainText('Nothing was applied')
  await load(body)
  await expect(panel(page).getByRole('region', { name: 'Review drawing file' })).toContainText(
    'Fibonacci arcs',
  )
  await press(page, 'Cancel import')
  await expect(panel(page).getByRole('region', { name: 'Review drawing file' })).toHaveCount(0)
  await load(body)
  await field(page, 'New set').fill('Imported arcs')
  await press(page, 'Import as new set')
  await expect(field(page, 'Active drawing set').locator('option:checked')).toHaveText('Imported arcs')
  await press(page, 'Done')
  await page.reload()
  await edit(page, 'Fibonacci arcs 1')
  await expect(field(page, 'Drawing label')).toHaveValue('')
  await expect(field(page, 'Curve coefficient')).toHaveValue('0.41')
  await expect(field(page, 'Curve color')).toHaveValue('#25f149')
  await expect(field(page, 'Selected curve').locator('option').last()).toContainText('Hidden')
  await press(page, 'Done')
  await open(page, 'Drawing sets')
  await field(page, 'Active drawing set').selectOption('')
  await press(page, 'Done')
  await edit(page, 'Fibonacci arcs 1')
  await expect(field(page, 'Drawing label')).toHaveValue('Do not include')
})
test.describe('touch tools', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } })
  test('Gann curve editing and file review controls fit both short orientations', async ({ page }) => {
    await control(page, 'Chart style')
    await press(page, 'Full screen')
    const fits = () =>
      expect.poll(() => panel(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await open(page)
    await expect(field(page, 'Find a drawing')).toBeVisible()
    await fits()
    await screenshot(page, 'tools-320')
    await field(page, 'Find a drawing').fill('gann')
    await press(page, 'Gann fans')
    await place(page, 0.12, 0.5, true)
    await page.setViewportSize({ width: 844, height: 390 })
    await place(page, 0.45, 0.28, true)
    await edit(page, 'Gann fans 1')
    await fits()
    await field(page, 'Time units').fill('3')
    await field(page, 'Price units').fill('5')
    await screenshot(page, 'gann-844')
    await page.setViewportSize({ width: 320, height: 568 })
    await fits()
    await screenshot(page, 'gann-320')
    await press(page, 'Apply changes')
    await press(page, 'Done')
    await open(page, 'Drawing sets')
    await panel(page).getByText('Drawing file', { exact: true }).click()
    await fits()
    await expect(button(panel(page), 'Download drawings')).toBeEnabled()
    await page.setViewportSize({ width: 844, height: 390 })
    await fits()
    await press(page, 'Done')
  })
})

test('Quick regression line survives replay and redraws as a separate channel only on request', async ({
  page,
}) => {
  await control(page, 'Full screen')
  await control(page, 'Chart style')
  await press(page, 'My Tools')
  await press(page, '+ Regression line')
  await press(page, 'Show toolbar')
  await control(page, 'Quick Regression line')
  await place(page, 0.24, 0.43)
  await place(page, 0.52, 0.38)
  await edit(page, 'Regression line 1')
  await paint(page)
  await expect.poll(async () => (await ink(page, false)).count).toBeGreaterThan(50)
  await control(page, 'Bar replay')
  await expect(button(chart(page), 'Quick Regression line')).toBeDisabled()
  await expect.poll(async () => (await ink(page, false)).count).toBe(0)
  await control(page, 'Bar replay')
  await edit(page, 'Regression line 1')
  await field(page, 'Redraw as regression channel').check()
  await press(page, 'Apply changes')
  await press(page, 'Edit Regression channel 1')
  await expect(field(page, 'Band method')).toHaveValue('residual')
  await press(page, 'Manage drawings')
  await press(page, 'Drawing tools')
  await press(page, 'Undo last drawing')
  await press(page, 'Manage drawings')
  await press(page, 'Edit Regression line 1')
  await expect(field(page, 'Drawing alert line')).toHaveCount(0)
  await press(page, 'Done')
})
