import { expect, test, type Locator, type Page } from '@playwright/test'
const button = (scope: Locator | Page, name: string) => scope.getByRole('button', { name, exact: true })
const chart = (p: Page, n = 0) => p.locator('.ct-chart').nth(n)
const pop = (p: Page) => p.locator('.ct-chart-pop')
const act = (p: Page, name: string) => button(pop(p), name).click()
const field = (p: Page, name: string) => pop(p).getByLabel(name, { exact: true })
const title = (p: Page, index: number) =>
  chart(p, index).locator('.ct-chart-stats').getAttribute('title')
async function open(p: Page, section: string, n = 0) {
  await button(chart(p, n), 'Chart style').click()
  await act(p, section)
}
async function sameTime(p: Page, n: number) {
  await open(p, 'Time frame & favorites', n)
  await field(p, 'Bar interval').selectOption('1m')
  await act(p, 'Apply time frame')
  await expect(chart(p, n)).toHaveAccessibleName('NVDA 1m chart')
}
async function hover(p: Page, n: number, x: number) {
  const plot = chart(p, n).locator('.ct-chart-plot')
  const width = await plot
    .locator('canvas')
    .evaluateAll((nodes) => Math.max(...nodes.map((node) => node.getBoundingClientRect().width)))
  await plot.hover({ position: { x: Math.floor(width * x), y: 45 } })
  await p.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )
  return title(p, n)
}
test('custom time buckets show complete OHLCV windows, replay only those bars and transfer through favorites', async ({
  page,
}) => {
  await page.goto('/demo')
  await open(page, 'Time frame & favorites')
  await field(page, 'Combine into custom bars').check()
  await field(page, 'Minutes per bar').fill('1')
  await expect(button(pop(page), 'Apply time frame')).toBeDisabled()
  await field(page, 'Minutes per bar').fill('3')
  await field(page, 'Favorite name').fill('Fast')
  await act(page, 'Save favorite')
  await act(page, 'Apply time frame')
  await expect(chart(page)).toHaveAccessibleName('NVDA 3m chart')
  await expect(chart(page).locator('.ct-chart-stats')).toContainText('3m · 124 complete')
  await expect(chart(page).locator('.ct-chart-stats')).toHaveAttribute('title', /15:39 ET/)
  await button(chart(page), 'Full screen').click()
  await button(chart(page), 'Bar replay').click()
  await expect(chart(page).locator('.ct-chart-stats')).toContainText('3m · 74 complete')
  await button(chart(page), 'Bar replay').click()
  await button(chart(page), 'Exit full screen').click()
  await open(page, 'Time frame & favorites', 1)
  await act(page, 'Load favorite Fast')
  await expect(chart(page, 1)).toHaveAccessibleName('NVDA 3m chart')
  await expect(chart(page, 1).locator('.ct-chart-stats')).toContainText('3m · 124 complete')
  await page.reload()
  await expect(chart(page)).toHaveAccessibleName('NVDA 3m chart')
  await open(page, 'Time frame & favorites')
  await field(page, 'Combine into custom bars').uncheck()
  await act(page, 'Apply time frame')
  await expect(chart(page)).toHaveAccessibleName('NVDA 1m chart')
  await expect(chart(page).locator('.ct-chart-stats')).not.toContainText('complete')
  await expect(chart(page, 1)).toHaveAccessibleName('NVDA 3m chart')
})

test('cursor sync is opt-in, maps bar dates and leaves pins, replay and unrelated groups independent', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/demo')
  await sameTime(page, 1)
  const latest = await title(page, 1)
  const early = await hover(page, 0, 0.32)
  expect(early).not.toBe(latest)
  expect(await title(page, 1)).toBe(latest)
  await open(page, 'Synchronize charts')
  await field(page, 'Synchronize crosshairs').check()
  await act(page, 'Done')
  const match = await hover(page, 0, 0.32)
  expect(match).not.toBe(latest)
  await expect.poll(() => title(page, 1)).toBe(match)
  await page.mouse.move(4, 4)
  await expect.poll(() => title(page, 1)).toBe(latest)
  const firstPlot = chart(page).locator('.ct-chart-plot')
  await firstPlot.press('Shift+ArrowLeft')
  const keyboard = await title(page, 0)
  expect(keyboard).not.toBe(latest)
  await expect.poll(() => title(page, 1)).toBe(keyboard)
  await chart(page, 1).locator('.ct-chart-plot').press('ArrowLeft')
  const transferred = await title(page, 1)
  expect(transferred).not.toBe(keyboard)
  await expect.poll(() => title(page, 0)).toBe(transferred)
  await chart(page, 1).locator('.ct-chart-plot').press('Home')
  await expect.poll(() => title(page, 0)).toBe(latest)
  await expect.poll(() => title(page, 1)).toBe(latest)
  await button(chart(page, 1), 'Pin NVDA').click()
  await hover(page, 0, 0.46)
  expect(await title(page, 1)).toBe(latest)
  await button(chart(page, 1), 'Unpin NVDA').click()
  const later = await hover(page, 0, 0.55)
  await expect.poll(() => title(page, 1)).toBe(later)
  await button(chart(page), 'Full screen').click()
  await button(chart(page), 'Bar replay').click()
  await hover(page, 0, 0.55)
  expect(await title(page, 1)).toBe(latest)
  await button(chart(page), 'Bar replay').click()
  await button(chart(page), 'Exit full screen').click()
  await button(page, 'Chart 2 link group').click()
  await page.locator('.flyout button').filter({ hasText: 'SPY' }).click()
  await expect(chart(page, 1)).toHaveAccessibleName('SPY 1m chart')
  await open(page, 'Synchronize charts', 1)
  await expect(field(page, 'Synchronize crosshairs')).not.toBeChecked()
  await act(page, 'Done')
  await page.reload()
  await open(page, 'Synchronize charts')
  await expect(field(page, 'Synchronize crosshairs')).not.toBeChecked()
  expect(errors).toEqual([])
})

test('detached chart canvas, time and price axes resize without any opener interaction', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/demo')
  await button(page, 'Chart layout').click()
  const popup = page.waitForEvent('popup')
  await page.getByText('Open linked chart', { exact: true }).click()
  const view = await popup
  view.on('pageerror', (e) => errors.push(e.message))
  const plot = chart(view).locator('.ct-chart-plot')
  await expect(chart(view).locator('.ct-chart-stats time')).toBeVisible()
  await expect(plot.locator('table')).toBeVisible()
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [801, 501],
    [1160, 780],
  ]) {
    await view.setViewportSize({ width, height })
    await expect
      .poll(() =>
        plot.evaluate((host) => {
          const table = host.querySelector('table')!
          return Math.max(
            Math.abs(host.clientWidth - table.clientWidth),
            Math.abs(host.clientHeight - table.clientHeight),
          )
        }),
      )
      .toBeLessThanOrEqual(2)
    await expect
      .poll(() =>
        plot.evaluate((host) => {
          const box = host.getBoundingClientRect()
          return [...host.querySelectorAll('canvas')]
            .filter((c) => c.clientWidth && c.clientHeight)
            .every((c) => {
              const r = c.getBoundingClientRect()
              return (
                r.left >= box.left - 2 &&
                r.right <= box.right + 2 &&
                r.bottom <= box.bottom + 2 &&
                r.top >= box.top - 2
              )
            })
        }),
      )
      .toBe(true)
  }
  await plot.hover({ position: { x: 128, y: 90 } })
  await button(chart(view), 'Zoom in').click()
  await view.close()
  await expect(chart(page)).toBeVisible()
  expect(errors).toEqual([])
})

test('zoom and pan synchronize visible timestamps, work in detached windows and stop on opt-out', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/demo')
  await sameTime(page, 1)
  await button(page, 'Chart layout').click()
  const child = page.waitForEvent('popup')
  await page.getByText('Open linked chart', { exact: true }).click()
  const view = await child
  view.on('pageerror', (e) => errors.push(e.message))
  await sameTime(view, 0)
  const before = await hover(page, 1, 0.25)
  await open(page, 'Synchronize charts')
  await field(page, 'Synchronize time ranges').check()
  await act(page, 'Match this time range')
  await open(view, 'Synchronize charts')
  await expect(field(view, 'Synchronize time ranges')).toBeChecked()
  await act(view, 'Done')
  await hover(page, 0, 0.4)
  await button(chart(page), 'Zoom in').click()
  await button(chart(page), 'Zoom in').click()
  await expect.poll(async () => hover(page, 1, 0.25)).not.toBe(before)
  const source = await hover(page, 0, 0.25)
  const mounted = await hover(page, 1, 0.25)
  const detached = await hover(view, 0, 0.25)
  const minute = (value: string | null) => {
    const match = value?.match(/(\d+):(\d+) ET/)
    if (!match) throw Error('No intraday cursor')
    return 60 * Number(match[1]) + Number(match[2])
  }
  expect(Math.abs(minute(source) - minute(mounted))).toBeLessThanOrEqual(1)
  expect(Math.abs(minute(source) - minute(detached))).toBeLessThanOrEqual(1)
  const plot = chart(page).locator('.ct-chart-plot')
  const r = (await plot.boundingBox())!
  await page.mouse.move(r.x + r.width * 0.35, r.y + 45)
  await page.mouse.down()
  await page.mouse.move(r.x + r.width * 0.6, r.y + 45, { steps: 12 })
  await page.mouse.up()
  await expect.poll(async () => hover(page, 1, 0.25)).not.toBe(mounted)
  await open(page, 'Synchronize charts')
  await field(page, 'Synchronize time ranges').uncheck()
  await act(page, 'Done')
  const paused = await hover(page, 1, 0.25)
  await hover(page, 0, 0.4)
  await button(chart(page), 'Zoom out').click()
  await button(chart(page), 'Zoom out').click()
  expect(await hover(page, 1, 0.25)).toBe(paused)
  await view.close()
  expect(errors).toEqual([])
})
