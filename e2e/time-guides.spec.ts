import { expect, test, type Locator, type Page } from '@playwright/test'
const b = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const pane = (p: Page, index = 0) => p.locator('.ct-chart').nth(index)
async function edit(p: Page, index = 0) {
  await b(pane(p, index), 'Chart style').click()
  const menu = p.locator('.ct-chart-pop')
  await b(menu, 'Appearance').click()
  return menu
}
async function pixels(p: Page, kind: 'shade' | 'candle' | 'friday', index = 0) {
  return pane(p, index)
    .locator('.ct-chart-plot canvas')
    .first()
    .evaluate((c, kind) => {
      const canvas = c as HTMLCanvasElement
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
      let hits = 0
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i],
          g = data[i + 1],
          b = data[i + 2]
        if (
          kind === 'shade'
            ? Math.abs(r - 38) < 2 && Math.abs(g - 47) < 2 && Math.abs(b - 56) < 2
            : kind === 'friday'
              ? Math.abs(r - 208) < 4 && Math.abs(g - 76) < 4 && Math.abs(b - 76) < 4
              : r === 54 && g === 220 && b === 81
        )
          hits++
      }
      return hits
    }, kind)
}
test('shading follows the extended session and daily third Fridays draw only when selected', async ({
  page,
}) => {
  await page.goto('/demo')
  const chart = pane(page)
  const stage = chart.locator('.ct-chart-plot')
  await expect.poll(() => pixels(page, 'candle')).toBeGreaterThan(0)
  await chart.locator('.ct-chart-session').click()
  await expect(chart.locator('.ct-chart-session')).toHaveText('EXT')
  await expect(chart.locator('.ct-chart-legend')).toBeVisible()
  const m = await edit(page)
  for (const l of ['Shade extended hours', 'Session breaks', 'Year breaks', 'Third Fridays'])
    await m.getByLabel(l, { exact: true }).check()
  await b(m, 'Apply').click()
  await stage.press('f')
  await expect.poll(() => pixels(page, 'shade')).toBeGreaterThan(500)
  if (process.env.LANE_DIR) await chart.screenshot({ path: process.env.LANE_DIR + '/time-extended.jpg' })
  await chart.locator('.ct-chart-session').click()
  await expect(chart.locator('.ct-chart-session')).toHaveText('RTH')
  await expect.poll(() => pixels(page, 'shade')).toBe(0)
  const daily = await edit(page, 2)
  await daily.getByLabel('Third Fridays', { exact: true }).check()
  await b(daily, 'Apply').click()
  await expect.poll(() => pixels(page, 'friday', 2)).toBeGreaterThan(15)
  if (process.env.LANE_DIR)
    await pane(page, 2).screenshot({ path: process.env.LANE_DIR + '/time-daily.jpg' })
  await page.reload()
  const again = await edit(page)
  await expect(again.getByLabel('Shade extended hours', { exact: true })).toBeChecked()
})
test('full expansion leaves prices reachable on zoom, fit and phone rotation', async ({ page }) => {
  await page.goto('/demo')
  const m = await edit(page)
  const input = m.getByLabel('Expansion (bars)')
  await input.fill('1000')
  await b(m, 'Apply').click()
  const stage = pane(page).locator('.ct-chart-plot')
  await expect.poll(() => pixels(page, 'candle')).toBeGreaterThan(0)
  await stage.press('+')
  await expect.poll(() => pixels(page, 'candle')).toBeGreaterThan(10)
  await page.setViewportSize({ width: 320, height: 568 })
  await stage.press('f')
  await expect.poll(() => pixels(page, 'candle')).toBeGreaterThan(0)
  await page.setViewportSize({ width: 844, height: 390 })
  await stage.press('Home')
  await expect.poll(() => pixels(page, 'candle')).toBeGreaterThan(0)
  await page.reload()
  await expect((await edit(page)).getByLabel('Expansion (bars)')).toHaveValue('1000')
})
