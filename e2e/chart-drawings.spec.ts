import { expect, test, type Locator, type Page } from '@playwright/test'
const button = (scope: Locator | Page, name: string) => scope.getByRole('button', { name, exact: true })
const chart = (p: Page, n = 0) => p.locator('.ct-chart').nth(n)
const pop = (p: Page) => p.locator('.ct-chart-pop')
const act = (p: Page, name: string) => button(pop(p), name).click()
const field = (p: Page, name: string) => pop(p).getByLabel(name, { exact: true })
async function open(p: Page, name?: string, n = 0) {
  await button(chart(p, n), 'Drawings').click()
  if (name) await act(p, name)
}
async function addPrice(p: Page, price: string, n = 0) {
  await open(p, 'Enter price level', n)
  await field(p, 'Level price').fill(price)
  await act(p, 'Add level')
}
async function point(p: Page, rx: number, ry: number, touch = false) {
  const el = chart(p).locator('.ct-chart-plot')
  const box = await el.boundingBox()
  const position = { x: Math.floor(rx * box!.width), y: Math.floor(ry * box!.height) }
  if (touch) await el.tap({ position })
  else await el.click({ position })
}
async function countGreen(p: Page) {
  return chart(p)
    .locator('.ct-chart-plot canvas')
    .evaluateAll((nodes) => {
      let count = 0
      for (const node of nodes as HTMLCanvasElement[]) {
        if (!node.width || !node.height) continue
        const data = node.getContext('2d')!.getImageData(0, 0, node.width, node.height).data
        for (let i = 0; i < data.length; i += 4)
          if (data[i] === 37 && data[i + 1] === 241 && data[i + 2] === 73 && data[i + 3] === 255) count++
      }
      return count
    })
}

test('text, arrow, ellipse, regression, anchored VWAP and three-point channels draw on canvas with editable styles and anchors', async ({
  page,
}) => {
  test.setTimeout(60000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/demo')
  await button(chart(page), 'Full screen').click()
  await open(page, 'Text note')
  await expect(button(pop(page), 'Place note')).toBeDisabled()
  await field(page, 'Note text').fill('Wait for the open')
  await act(page, 'Place note')
  await point(page, 0.35, 0.5)
  const names = [
    'Up arrow',
    'Down arrow',
    'Arrow line',
    'Ellipse',
    'Regression channel',
    'Anchored VWAP',
    'Parallel channel',
  ]
  for (const [i, name] of names.entries()) {
    await open(page, name)
    await point(page, 0.25 + i * 0.045, 0.43)
    if (['Arrow line', 'Ellipse', 'Regression channel', 'Parallel channel'].includes(name))
      await point(page, 0.68, 0.28)
    if (name === 'Parallel channel') {
      await expect(chart(page).locator('.ct-chart-prompt')).toContainText('Choose the channel width')
      await point(page, 0.64, 0.55)
    }
    await expect(chart(page).locator('.ct-chart-prompt')).toHaveCount(0)
  }
  await open(page, 'Manage drawings')
  await expect(pop(page)).toContainText('Wait for the open')
  await expect(pop(page).locator('.ct-shelf-item')).toHaveCount(8)
  await act(page, 'Edit Regression channel 6')
  await field(page, 'Band method').selectOption('extremes')
  await field(page, 'Width multiplier').fill('1.5')
  await act(page, 'Apply changes')
  await expect(pop(page)).toContainText('Raff high/low')
  await act(page, 'Edit Parallel channel 8')
  await field(page, 'Drawing color').fill('#25f149')
  await field(page, 'Drawing width').selectOption('4')
  await field(page, 'Drawing pattern').selectOption('Dotted')
  await act(page, 'Apply changes')
  await expect.poll(() => countGreen(page)).toBeGreaterThan(60)
  await act(page, 'Hide Parallel channel 8')
  await expect.poll(() => countGreen(page)).toBe(0)
  await act(page, 'Show Parallel channel 8')
  await act(page, 'Edit Parallel channel 8')
  await act(page, 'Set width')
  await point(page, 0.57, 0.24)
  await expect.poll(() => countGreen(page)).toBeGreaterThan(60)
  await open(page, 'Manage drawings')
  await act(page, 'Lock Text note 1')
  await expect(button(pop(page), 'Remove Text note 1')).toBeDisabled()
  await act(page, 'Clear unlocked')
  await act(page, 'Confirm clear')
  await expect(pop(page).locator('.ct-shelf-item')).toHaveCount(1)
  await act(page, 'Drawing tools')
  await act(page, 'Undo last drawing')
  await expect(pop(page)).toContainText('8/32')
  await act(page, 'Redo drawing')
  await expect(pop(page)).toContainText('1/32')
  await act(page, 'Done')
  await page.reload()
  await open(page, 'Manage drawings')
  await expect(pop(page)).toContainText('Wait for the open')
  await expect(button(pop(page), 'Remove Text note 1')).toBeDisabled()
  expect(errors).toEqual([])
})

test('named sets share only selected panes of the same symbol, ignore stale undo and retain local defaults', async ({
  page,
}) => {
  await page.goto('/demo')
  await addPrice(page, '180')
  await open(page, 'Drawing sets')
  await field(page, 'Drawing set name').fill('Swing')
  await act(page, 'Save a copy')
  await expect(field(page, 'Active drawing set').locator('option:checked')).toHaveText('Swing')
  await act(page, 'Done')
  await open(page, 'Drawing sets', 1)
  await field(page, 'Active drawing set').selectOption({ label: 'Swing' })
  await act(page, 'Done')
  await addPrice(page, '179.55', 1)
  await open(page, 'Manage drawings')
  await expect(pop(page)).toContainText('179.55')
  await act(page, 'Edit Horizontal level 1')
  await field(page, 'Drawing price').fill('188.25')
  await field(page, 'Drawing label').fill('Resistance')
  await act(page, 'Apply changes')
  await act(page, 'Done')
  await open(page, undefined, 1)
  await expect(button(pop(page), 'Undo last drawing')).toBeDisabled()
  await act(page, 'Manage drawings')
  await expect(pop(page)).toContainText('Resistance')
  await act(page, 'Done')
  await open(page, undefined, 2)
  await expect(pop(page)).toContainText('0/32')
  await act(page, 'Done')
  await page.locator('[data-symbol=AAPL].ticker-row').click()
  await open(page, 'Drawing sets')
  await expect(field(page, 'Active drawing set').locator('option')).toHaveCount(1)
  await act(page, 'Done')
  await page.locator('[data-symbol=NVDA].ticker-row').click()
  await page.reload()
  await open(page, 'Drawing sets', 1)
  await expect(field(page, 'Active drawing set').locator('option:checked')).toHaveText('Swing')
  await field(page, 'Drawing set name').fill('Breakout')
  await act(page, 'Rename set')
  await act(page, 'Done')
  await open(page, 'Drawing sets')
  await expect(field(page, 'Active drawing set').locator('option:checked')).toHaveText('Breakout')
  await act(page, 'Delete set')
  await act(page, 'Confirm delete')
  await act(page, 'Drawing tools')
  await expect(pop(page)).toContainText('1/32')
  await act(page, 'Manage drawings')
  await expect(pop(page)).toContainText('180.00')
  await act(page, 'Done')
  await open(page, undefined, 1)
  await expect(pop(page)).toContainText('0/32')
})

test('horizontal drawing alerts open a fixed-price review with exact level and direction', async ({
  page,
}) => {
  await page.goto('/demo')
  await addPrice(page, '178.125')
  await open(page, 'Manage drawings')
  await act(page, 'Edit Horizontal level 1')
  await act(page, 'Alert below')
  await expect(page.getByLabel('Alert condition')).toHaveValue('below')
  await expect(page.getByLabel('Alert price')).toHaveValue('178.125')
  await expect(page.locator('.jr-alert-form .jr-top b')).toHaveText('NVDA')
  await expect(page.getByText(/This alert uses a fixed price/)).toBeVisible()
  await expect(button(page, 'Add alert')).toBeVisible()
})

test.describe('touch drawing editor', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } })
  test('mobile controls fit in portrait and accept a shape over a rotation', async ({ page }) => {
    await page.goto('/demo')
    await button(chart(page), 'Chart style').tap()
    await act(page, 'Full screen')
    await open(page)
    const fits = () =>
      expect.poll(() => pop(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await fits()
    await act(page, 'Parallel channel')
    await point(page, 0.18, 0.45, true)
    await page.setViewportSize({ width: 844, height: 390 })
    await point(page, 0.57, 0.38, true)
    await point(page, 0.6, 0.69, true)
    await open(page, 'Manage drawings')
    await expect(pop(page).locator('.ct-shelf-item')).toHaveCount(1)
    await page.setViewportSize({ width: 320, height: 568 })
    await fits()
    await act(page, 'Edit Parallel channel 1')
    await fits()
    await field(page, 'Drawing label').fill('Phone channel')
    await act(page, 'Apply changes')
    await expect(pop(page)).toContainText('Phone channel')
  })
})
