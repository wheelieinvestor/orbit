import { expect, test, type Page, type Locator } from '@playwright/test'

const chart = (page: Page) => page.locator('.ct-chart').first()
const panel = (page: Page) => page.locator('.ct-chart-pop')
const plot = (page: Page) => chart(page).locator('.ct-chart-plot')
const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true })
const control = (page: Page, name: string) => button(chart(page), name).click()
const choose = (page: Page, name: string) => button(panel(page), name).click()
const field = (page: Page, name: string) => panel(page).getByLabel(name, { exact: true })
const prompt = (page: Page) => chart(page).locator('.ct-chart-prompt')
const fork = 'Andrews’ pitchfork'
async function open(page: Page, name: string) {
  await control(page, 'Drawings')
  await choose(page, name)
}
async function edit(page: Page, name: string) {
  await open(page, 'Manage drawings')
  await choose(page, 'Edit ' + name)
}
async function point(page: Page, x: number, y: number, mode: 'left' | 'right' | 'tap' = 'left') {
  const target = plot(page)
  const box = (await target.boundingBox())!
  const position = { x: Math.floor(x * box.width), y: Math.floor(y * box.height) }
  if (mode === 'tap') await target.tap({ position })
  else await target.click({ button: mode, position })
}
async function paint(page: Page) {
  await field(page, 'Drawing color').fill('#25f149')
  await field(page, 'Drawing width').selectOption('3')
  await field(page, 'Drawing pattern').selectOption('Solid')
  await choose(page, 'Apply changes')
}
// Read a cross-section of the actual pane. Counting rendered groups also
// catches the regressions where a stored drawing exists but never paints.
async function strokes(page: Page, vertical: boolean) {
  return plot(page)
    .locator('canvas')
    .evaluateAll((nodes, vertical) => {
      const hits: number[] = []
      for (const el of nodes as HTMLCanvasElement[]) {
        const { width, height } = el
        if (!width || !height) continue
        const data = el
          .getContext('2d')!
          .getImageData(
            vertical ? 0 : Math.round(0.76 * width),
            vertical ? Math.round(0.7 * height) : 0,
            vertical ? width : 1,
            vertical ? 1 : height,
          ).data
        let prior = false
        for (let i = 0; i < data.length; i += 4) {
          const seen = data[i] === 37 && data[i + 1] === 241 && data[i + 2] === 73 && data[i + 3] === 255
          if (seen && !prior) hits.push(i / 4)
          prior = seen
        }
      }
      return hits
    }, vertical)
}
test('pitchfork rays retain their own hits, saved handles and replay boundaries', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/demo')
  await control(page, 'Full screen')
  await control(page, 'Chart style')
  await choose(page, 'My Tools')
  for (const name of ['Pitchfork', 'Cycle brackets', 'Fib time ratios', 'Fib time extensions'])
    await choose(page, '+ ' + name)
  await choose(page, 'Show toolbar')
  await control(page, 'Quick Pitchfork')
  await point(page, 0.16, 0.46)
  await point(page, 0.32, 0.29)
  await point(page, 0.25, 0.41)
  await expect(prompt(page)).toContainText('later third pivot')
  await point(page, 0.48, 0.63)
  await expect(prompt(page)).toHaveCount(0)
  await edit(page, fork + ' 1')
  await paint(page)
  await choose(page, 'Done')
  await expect.poll(async () => (await strokes(page, false)).length).toBe(3)
  await point(page, 0.68, 0.29, 'right')
  await expect(field(page, 'Drawing alert line').locator('option:checked')).toContainText('Second pivot')
  await choose(page, 'Check prior crossings')
  await expect(panel(page).getByRole('status')).toContainText('close pairs')
  await expect(button(panel(page), 'Create drawing alert')).toHaveCount(0)
  await choose(page, 'Edit drawing')
  await choose(page, 'Move third')
  await point(page, 0.53, 0.59)
  await open(page, 'Drawing sets')
  await field(page, 'Drawing set name').fill('Three pivots')
  await choose(page, 'Save a copy')
  await choose(page, 'Done')
  await open(page, 'Manage drawings')
  await choose(page, 'Lock ' + fork + ' 1')
  await expect(button(panel(page), 'Remove ' + fork + ' 1')).toBeDisabled()
  await choose(page, 'Hide ' + fork + ' 1')
  await expect.poll(() => strokes(page, false)).toEqual([])
  await choose(page, 'Drawing tools')
  await choose(page, 'Undo last drawing')
  await choose(page, 'Done')
  await expect.poll(async () => (await strokes(page, false)).length).toBe(3)
  await control(page, 'Bar replay')
  await expect.poll(() => strokes(page, false)).toEqual([])
  await expect(button(chart(page), 'Quick Pitchfork')).toBeDisabled()
  await control(page, 'Bar replay')
  await expect.poll(async () => (await strokes(page, false)).length).toBe(3)
  await page.reload()
  await open(page, 'Drawing sets')
  await expect(field(page, 'Active drawing set').locator('option:checked')).toHaveText('Three pivots')
  await choose(page, 'Drawing tools')
  await choose(page, 'Manage drawings')
  await expect(button(panel(page), 'Unlock ' + fork + ' 1')).toBeEnabled()
  expect(errors).toEqual([])
})

test('time projections and cycle lines paint at selectable bar positions without becoming price alerts', async ({
  page,
}) => {
  await page.goto('/demo')
  await control(page, 'Full screen')
  await open(page, 'Fibonacci time extensions')
  await point(page, 0.15, 0.35)
  await point(page, 0.3, 0.27)
  await expect(prompt(page)).toContainText('projection start')
  await point(page, 0.46, 0.52)
  await edit(page, 'Fibonacci time extensions 1')
  await expect(field(page, 'Drawing alert line')).toHaveCount(0)
  await field(page, 'Fibonacci time basis').selectOption('time')
  await paint(page)
  await choose(page, 'Done')
  await expect.poll(async () => (await strokes(page, true)).length).toBeGreaterThan(5)
  const lines = await strokes(page, true)
  await plot(page).click({ button: 'right', position: { x: lines[3], y: 300 } })
  await expect(panel(page)).toContainText('Fibonacci time extensions 1')
  await expect(button(panel(page), 'Check prior crossings')).toHaveCount(0)
  await choose(page, 'Edit drawing')
  await expect(field(page, 'Fibonacci time basis')).toHaveValue('time')
  await choose(page, 'Move third')
  await point(page, 0.57, 0.56)
  await open(page, 'Manage drawings')
  await choose(page, 'Hide Fibonacci time extensions 1')
  await choose(page, 'Done')
  await open(page, 'Cycle brackets')
  await point(page, 0.2, 0.21)
  await point(page, 0.32, 0.38)
  await edit(page, 'Cycle brackets 2')
  await field(page, 'Cycle style').selectOption('lines')
  await field(page, 'Cycle period in bars').fill('0')
  await expect(button(panel(page), 'Apply changes')).toBeDisabled()
  await field(page, 'Cycle period in bars').fill('9')
  await paint(page)
  await choose(page, 'Done')
  await expect.poll(async () => (await strokes(page, true)).length).toBeGreaterThan(6)
  const boundaries = await strokes(page, true)
  const gaps = boundaries.slice(1).map((x, i) => x - boundaries[i])
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1)
  await page.reload()
  await edit(page, 'Cycle brackets 2')
  await expect(field(page, 'Cycle style')).toHaveValue('lines')
  await expect(field(page, 'Cycle period in bars')).toHaveValue('9')
})

test('cycle arcs stay clickable above volume and move with the price area', async ({ page }) => {
  await page.goto('/demo')
  await control(page, 'Full screen')
  await open(page, 'Cycle brackets')
  await point(page, 0.19, 0.4)
  await point(page, 0.3, 0.48)
  await edit(page, 'Cycle brackets 1')
  await paint(page)
  await choose(page, 'Done')
  const area = await plot(page)
    .locator('canvas')
    .evaluateAll(
      (nodes) =>
        (nodes as HTMLCanvasElement[])
          .map(({ width, height }) => ({ width, height }))
          .sort((a, b) => b.width * b.height - a.width * a.height)[0],
    )
  for (const volume of [true, false]) {
    if (!volume) {
      await control(page, 'Studies')
      await field(page, 'Volume').uncheck()
      await page.keyboard.press('Escape')
    }
    await expect
      .poll(async () => {
        const [y] = await strokes(page, false)
        return volume ? y < 0.81 * area.height : y > 0.9 * area.height
      })
      .toBe(true)
    const [y] = await strokes(page, false)
    await plot(page).click({ button: 'right', position: { x: Math.round(0.76 * area.width), y } })
    await expect(panel(page)).toContainText('Cycle brackets 1')
    await choose(page, 'Done')
  }
})

test.describe('touch chart', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } })
  test('three pivots and the editable cycle period fit a narrow screen across rotation', async ({
    page,
  }) => {
    await page.goto('/demo')
    await button(chart(page), 'Chart style').tap()
    await choose(page, 'Full screen')
    const fits = async () =>
      expect.poll(() => panel(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await control(page, 'Drawings')
    await fits()
    await choose(page, fork)
    await point(page, 0.1, 0.38, 'tap')
    await point(page, 0.27, 0.17, 'tap')
    await point(page, 0.49, 0.49, 'tap')
    await edit(page, fork + ' 1')
    await fits()
    await choose(page, 'Done')
    await open(page, 'Fibonacci time ratios')
    await point(page, 0.17, 0.32, 'tap')
    await point(page, 0.48, 0.49, 'tap')
    await edit(page, 'Fibonacci time ratios 2')
    await fits()
    await choose(page, 'Done')
    await open(page, 'Cycle brackets')
    await point(page, 0.19, 0.38, 'tap')
    await point(page, 0.4, 0.32, 'tap')
    await edit(page, 'Cycle brackets 3')
    await fits()
    await page.setViewportSize({ width: 844, height: 390 })
    await fits()
    await expect(field(page, 'Cycle style')).toHaveValue('arcs')
    await field(page, 'Cycle period in bars').fill('3')
    await choose(page, 'Apply changes')
    await expect(panel(page).locator('.ct-shelf-item')).toHaveCount(3)
  })
})
