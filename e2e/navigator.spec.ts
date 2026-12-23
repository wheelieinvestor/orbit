import { test, expect, type Locator, type Page } from '@playwright/test'

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true })
const chart = (p: Page, n = 0) => p.locator('.ct-chart').nth(n)
const pop = (p: Page) => p.locator('.ct-chart-pop')
const range = (p: Page, n = 0) => chart(p, n).getByRole('slider', { name: 'Visible chart range' })
const start = async (p: Page, n = 0) => Number(await range(p, n).getAttribute('aria-valuenow'))
async function enable(p: Page, n = 0) {
  await button(chart(p, n), 'Chart style').click()
  await button(pop(p), 'Time frame & favorites').click()
  await pop(p).getByLabel('Chart Navigator', { exact: true }).check()
  await pop(p).getByLabel('Bar interval', { exact: true }).selectOption('1m')
  await button(pop(p), 'Apply time frame').click()
  await expect(range(p, n)).toHaveAttribute('data-full', 'false')
  await expect.poll(() => start(p, n)).toBeGreaterThan(2)
}
async function drag(p: Page, a: number, b: number) {
  const rect = (await range(p).boundingBox())!
  const move = (where: number) =>
    p.mouse.move(rect.x + rect.width * where, rect.y + rect.height / 2, { steps: 6 })
  await move(a)
  await p.mouse.down()
  await move(b)
  await p.mouse.up()
}

test('navigator follows zoom, one-bar steps, keyboard, a new range, dragging and replay without showing future bars', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/demo')
  await expect(range(page)).toHaveCount(0)
  await enable(page)
  await expect(range(page, 1)).toHaveCount(0)
  const first = await start(page)
  await button(chart(page), 'Move one bar earlier').click()
  await expect.poll(() => start(page)).toBe(first - 1)
  await button(chart(page), 'Move one bar later').click()
  await expect.poll(() => start(page)).toBe(first)
  const track = range(page)
  const max = Number(await track.getAttribute('aria-valuemax'))
  await track.press('Home')
  await expect.poll(() => start(page)).toBe(1)
  await expect(button(chart(page), 'Move one bar earlier')).toBeDisabled()
  await track.press('ArrowRight')
  await expect.poll(() => start(page)).toBe(2)
  await track.press('End')
  await expect.poll(() => start(page)).toBe(first)
  await track.press('f')
  await expect(track).toHaveAttribute('data-full', 'true')
  await expect(track.locator('.ct-nav-thumb')).toHaveCount(0)
  await drag(page, 0.15, 0.45)
  await expect.poll(() => start(page)).toBeGreaterThan(max * 0.12)
  expect(await start(page)).toBeLessThan(max * 0.19)
  await drag(page, 0.3, 0.65)
  await expect.poll(() => start(page)).toBeGreaterThan(max * 0.45)
  const normal = await track.getAttribute('aria-valuetext')
  await track.press('+')
  await expect(track).not.toHaveAttribute('aria-valuetext', normal!)
  await button(chart(page), 'Full screen').click()
  await button(chart(page), 'Bar replay').click()
  await expect(track).toHaveAttribute('aria-valuemax', String(Math.floor(max * 0.6)))
  await expect(track).not.toHaveAttribute('aria-valuetext', /15:4[12] ET/)
  await button(chart(page), 'Bar replay').click()
  await expect(track).toHaveAttribute('aria-valuemax', String(max))
  await page.reload()
  await expect(track).toHaveAttribute('aria-valuemax', String(max))
  await button(chart(page), 'Close Chart Navigator').click()
  await expect(track).toHaveCount(0)
  await page.reload()
  await expect(chart(page).locator('.ct-chart-stats time')).toBeVisible()
  await expect(track).toHaveCount(0)
  expect(errors).toEqual([])
})

test('navigator publishes the actual overlapping range to another linked chart only with sync enabled', async ({
  page,
}) => {
  await page.goto('/demo')
  await enable(page)
  await enable(page, 1)
  const second = await start(page, 1)
  await range(page).press('Home')
  await expect.poll(() => start(page)).toBe(1)
  expect(await start(page, 1)).toBe(second)
  await button(chart(page), 'Chart style').click()
  await button(pop(page), 'Synchronize charts').click()
  await pop(page).getByLabel('Synchronize time ranges', { exact: true }).check()
  await button(pop(page), 'Match this time range').click()
  await expect.poll(() => start(page, 1)).toBeLessThan(3)
  await range(page).press('End')
  await expect.poll(() => start(page, 1)).toBeGreaterThan(10)
  await expect.poll(async () => Math.abs((await start(page)) - (await start(page, 1)))).toBeLessThan(2)
})

test.describe('narrow chart', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true })
  test('touch navigation retains real chart space when rotated', async ({ page }) => {
    await page.goto('/demo')
    await enable(page)
    const track = range(page)
    const rect = (await track.boundingBox())!
    expect(rect.width).toBeGreaterThan(130)
    await track.tap({ position: { x: 8, y: 10 } })
    await expect.poll(() => start(page)).toBeLessThan(12)
    await button(chart(page), 'Move one bar later').tap()
    await page.setViewportSize({ width: 568, height: 320 })
    await expect(track).toBeVisible()
    await expect
      .poll(async () => (await chart(page).locator('.ct-chart-plot').boundingBox())?.height ?? 0)
      .toBeGreaterThan(40)
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBeLessThanOrEqual(0)
    await button(chart(page), 'Close Chart Navigator').tap()
    await expect(track).toHaveCount(0)
  })
})
