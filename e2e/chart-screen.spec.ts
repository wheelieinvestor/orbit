import { expect, test, type Locator, type Page } from '@playwright/test'
const btn = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
async function covers(chart: Locator) {
  await expect
    .poll(() =>
      chart.evaluate((node) => {
        const r = node.getBoundingClientRect()
        return (
          r.x === 0 &&
          r.y === 0 &&
          Math.abs(r.width - innerWidth) < 1 &&
          Math.abs(r.height - innerHeight) < 1 &&
          [
            [6, 6],
            [innerWidth - 8, 8],
            [7, innerHeight - 7],
            [innerWidth - 7, innerHeight - 7],
            [innerWidth * 0.5, innerHeight * 0.5],
          ].every(([x, y]) => node.contains(document.elementFromPoint(x, y)))
        )
      }),
    )
    .toBe(true)
}
test('full-screen preserves the chart, oscillator, drawing state and replay through Escape and Back', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/demo')
  const first = page.locator('.ct-chart').first()
  const canvas = first.locator('.ct-chart-plot canvas').first()
  await expect(canvas).toBeVisible()
  const original = await canvas.elementHandle()
  await btn(first, 'Studies').click()
  await page.getByRole('checkbox', { name: 'MACD', exact: true }).check()
  await page.keyboard.press('Escape')
  await btn(first, 'Full screen').click()
  await covers(first)
  await expect(first.locator('.ct-macd-legend')).toBeVisible()
  await btn(first, 'Bar replay').click()
  await btn(first, 'Chart style').click()
  await page.keyboard.press('Escape')
  await expect(first).toHaveAttribute('data-screen', 'true')
  await expect(first.locator('.ct-replay')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(first).not.toHaveAttribute('data-screen', 'true')
  await expect(first.locator('.ct-replay')).toBeVisible()
  await btn(first, 'Bar replay').click()
  await btn(first, 'Full screen').click()
  await covers(first)
  await page.goBack()
  await expect(first).not.toHaveAttribute('data-screen', 'true')
  await expect(page).toHaveURL(/\/demo$/)
  expect(await original!.evaluate((el) => el.isConnected)).toBe(true)
  await expect(page.locator('.ct-chart')).toHaveCount(3)
  expect(errors).toEqual([])
})
test('a Flexible Grid chart covers its cell, dividers and desktop navigation and restores the grid', async ({
  page,
}) => {
  await page.goto('/demo')
  await btn(page, 'Chart layout').click()
  await btn(page.locator('.flyout'), 'Flexible Grid').click()
  const first = page.locator('.fg-cell .ct-chart').first()
  const box = await first.boundingBox()
  await btn(first, 'Full screen').click()
  await covers(first)
  await btn(first, 'Exit full screen').click()
  await expect(first).not.toHaveAttribute('data-screen', 'true')
  await expect.poll(() => first.boundingBox()).toEqual(box)
})
test.describe('Full-screen phone chart', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })
  test('narrow chart toolbars preserve symbols, groups and the last visible action', async ({
    page,
  }) => {
    await page.goto('/demo')
    const tools = page.locator('.ct-chart-tools')
    await expect(tools).toHaveCount(3)
    for (const [width, height] of [
      [844, 390],
      [320, 568],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height })
      if (width === 844)
        await expect.poll(() => tools.first().evaluate((node) => node.clientWidth)).toBeLessThan(300)
      else await expect.poll(() => tools.first().evaluate((node) => node.clientWidth)).toBe(width)
      await expect(page.locator('.ct-chart-tools strong')).toHaveText(['NVDA', 'NVDA', 'NVDA'])
      await expect
        .poll(() =>
          tools.evaluateAll((rows) =>
            rows.every((row) => {
              const symbol = row.querySelector('strong')!
              const group = row.querySelector('.group-link')!
              const last = row.querySelector('button[aria-label="Expand chart"]')!
              return (
                symbol.scrollWidth <= symbol.clientWidth &&
                group.clientWidth >= 24 &&
                last.clientWidth >= 24 &&
                row.scrollWidth <= row.clientWidth
              )
            }),
          ),
        )
        .toBe(true)
      await btn(tools.first(), 'Chart 1 link group').tap()
      await expect(page.locator('.flyout button').filter({ hasText: 'SPY' })).toBeVisible()
      await page.keyboard.press('Escape')
    }
  })
  test('portrait, landscape and menu exit preserve the pane and source', async ({ page }) => {
    await page.goto('/demo')
    const first = page.locator('.ct-chart').first()
    await btn(first, 'Full screen').tap()
    await covers(first)
    await page.setViewportSize({ width: 844, height: 390 })
    await covers(first)
    await btn(first, 'Studies').tap()
    await page.getByRole('checkbox', { name: 'Simple MA', exact: true }).check()
    await btn(page.locator('.ct-chart-pop'), 'Done').tap()
    await page.setViewportSize({ width: 320, height: 568 })
    await covers(first)
    await btn(first, 'Exit full screen').tap()
    await expect(first).not.toHaveAttribute('data-screen', 'true')
    await btn(first, 'Chart style').tap()
    await btn(page.locator('.ct-chart-pop'), 'Full screen').tap()
    await covers(first)
    await expect(first.locator('.ct-chart-legend')).toContainText('SMA')
    await page.goBack()
    await expect(first).not.toHaveAttribute('data-screen', 'true')
    await expect(page).toHaveURL(/\/demo$/)
  })
})
