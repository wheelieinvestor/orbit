import { test, expect, type Page } from '@playwright/test'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const click = (p: Page, name: string) => button(p, name).click()
const field = (p: Page, name: string) => p.getByLabel(name, { exact: true })
const editor = (p: Page) => field(p, 'Strategy script')
async function open(page: Page) {
  await page.goto('/demo')
  await click(page, 'Tools')
  await expect(page.locator('.sl-metrics')).toBeVisible()
}
async function example(page: Page, name: string) {
  await field(page, 'Load example').selectOption(name)
  await click(page, 'Run test')
  await expect(page.locator('.sl-problem')).toHaveCount(0)
}
async function screenshot(page: Page, name: string) {
  if (process.env.LANE_DIR)
    await page.screenshot({ path: process.env.LANE_DIR + '/study-' + name + '.jpg' })
}

test('cloud, labels and crossover events render on real charts, toggle and follow a replay prefix', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await open(page)
  await example(page, 'Trend cloud')
  const chart = page.locator('.sl-chart')
  await expect(chart.locator('.sl-cloud path[data-side="above"]')).toHaveCount(1)
  await expect(chart.locator('.sl-cloud path[data-side="below"]')).toHaveCount(1)
  await expect(chart.locator('.sl-label').first()).toContainText('Last $')
  await expect(chart.locator('.sl-bubble').first()).toBeVisible()
  await screenshot(page, 'trend-cloud')
  await click(page, 'Drawings')
  await expect(chart.locator('.sl-label,.sl-cloud,.sl-captions,.sl-events')).toHaveCount(0)
  await expect(chart.locator('[data-painting="line"]')).toHaveCount(2)
  await click(page, 'Drawings')
  await click(page, 'Previous annotation')
  const slider = chart.getByRole('slider')
  await expect(slider).toHaveAttribute('aria-valuetext', / · (Down|Up)$/)
  await slider.press('Enter')
  await expect(field(page, 'Replay bar')).toBeVisible()
  await expect(chart.locator('.sl-legend')).toContainText(/fast [\d.]+/)
  await field(page, 'Replay bar').press('Home')
  await expect(chart.locator('.sl-cloud path')).toHaveCount(0)
  await expect(chart.locator('.sl-event-pins')).toHaveCount(0)
  await expect(chart.locator('.sl-label').first()).toContainText('Last $')
  await expect(chart.locator('.sl-canvas svg')).not.toHaveAttribute('viewBox', /NaN/)
  await click(page, 'Equity')
  await expect(chart.locator('.sl-label,.sl-cloud,.sl-events')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('lower painting styles support keyboard marker navigation and never replace the price labels in Equity', async ({
  page,
}) => {
  await open(page)
  await example(page, 'Momentum histogram')
  const chart = page.locator('.sl-chart')
  await expect(chart.locator('.sl-lower')).toHaveCount(1)
  await expect(chart.locator('[data-painting="histogram"] path')).toHaveCount(2)
  await expect(chart.locator('.sl-event-line')).toHaveCount(2)
  await expect(chart.locator('.sl-label')).toContainText('%')
  const slider = chart.getByRole('slider')
  await slider.press('Alt+ArrowLeft')
  await expect(slider).toHaveAttribute('aria-valuetext', / · (Negative|Positive)$/)
  const first = await slider.getAttribute('aria-valuenow')
  await slider.press('Alt+ArrowLeft')
  await expect(slider).not.toHaveAttribute('aria-valuenow', first!)
  await slider.press('Alt+ArrowRight')
  await expect(slider).toHaveAttribute('aria-valuenow', first!)
  await click(page, 'Last values')
  await expect(chart.locator('.sl-last')).toHaveCount(1)
  await screenshot(page, 'momentum')
  await click(page, 'Equity')
  await expect(chart.locator('.sl-last,.sl-label,.sl-event-pins')).toHaveCount(0)
  await expect(chart.locator('.sl-legend')).toContainText('Buy & hold')
  await click(page, 'Price')
  await expect(chart.locator('.sl-event-line')).toHaveCount(2)
})

test('chart legend carries saved label and plot visibility without evaluating label markup', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await open(page)
  const source =
    'plot highline=high;highline.Hide();plot lowline=low;lowline.HideTitle();plot center=close;center.HideBubble();AddLabel(yes,"<b> #1 </b> " + AsDollars(close),Color.LIME);AddCloud(high,low);'
  await editor(page).fill(source)
  await click(page, 'Run test')
  await expect(page.locator('.sl-label')).toContainText('<b> #1 </b> $')
  await expect(page.locator('.sl-label b')).toHaveCount(0)
  await expect(page.locator('.sl-legend')).not.toContainText(/highline|lowline/)
  await expect(page.locator('[data-painting="line"]')).toHaveCount(2)
  await click(page, 'Last values')
  await expect(page.locator('.sl-last')).toHaveCount(1)
  for (const [name, code] of [
    ['Saved chart labels', source],
    ['Label alone', 'declare lower; AddLabel(yes, "Only " + AsText(close), Color.CYAN);'],
    ['Invisible line', 'plot hidden=close; hidden.SetHiding(yes);'],
  ]) {
    await editor(page).fill(code)
    await click(page, 'Formula library')
    await field(page, 'Formula name').fill(name)
    await click(page, 'Save as new')
    await click(page, 'Close dialog')
  }
  await click(page, 'Charts')
  const pane = page.locator('.ct-chart').first()
  const studyMenu = pane.getByRole('button', { name: 'Studies', exact: true })
  await studyMenu.click()
  const choose = field(page, 'Chart formula')
  await choose.selectOption({ label: 'Saved chart labels' })
  await expect(page.locator('.ct-formula-select')).toContainText('Strategy Lab')
  const values = pane.locator('.ct-formula-values')
  await expect(values).toContainText('center')
  await expect(values).not.toContainText(/highline|lowline/)
  await expect(values.locator('.ct-formula-label')).toContainText('<b> #1 </b> $')
  await expect(values.locator('.ct-formula-label b')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await screenshot(page, 'saved-label')
  await studyMenu.click()
  await choose.selectOption({ label: 'Label alone' })
  await expect(values.locator('.ct-formula-label')).toContainText(/Only \d+/)
  await choose.selectOption({ label: 'Invisible line' })
  await expect(values).toHaveCount(0)
  await expect(page.locator('.ct-formula-select')).toContainText('No visible plots or labels')
  await page.keyboard.press('Escape')
  await expect(pane.locator('canvas').first()).toBeVisible()
  expect(errors).toEqual([])
})

test('phone charts limit captions, expose each event to the cursor and retain regular layout when the chart is crowded', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 630 })
  await open(page)
  await click(page, 'Edit script')
  await editor(page).fill(
    'plot p=close; p.SetPaintingStrategy(PaintingStrategy.LINE_VS_POINTS); AddLabel(yes,"Latest #1",Color.CYAN); AddChartBubble(yes,high, "Bar " + BarNumber() + "\\n" + AsDollars(close),Color.YELLOW); AddVerticalLine(yes,"Always");',
  )
  await click(page, 'Run test')
  const chart = page.locator('.sl-chart')
  await expect(chart.locator('.sl-events')).toContainText('120 marked bars')
  expect(await chart.locator('.sl-bubble').count()).toBeLessThan(6)
  await click(page, 'Previous annotation')
  await expect(chart.locator('.sl-events')).toContainText(/Bar \d+/)
  await expect(chart.locator('.sl-events')).toContainText('Always')
  await screenshot(page, '320')
  await field(page, 'Chart range').selectOption('2500')
  await expect(chart.locator('.sl-captions')).toBeVisible()
  const overlay = chart.locator('.sl-canvas')
  expect(await overlay.locator('svg *').count()).toBeLessThan(24)
  for (const size of [
    { width: 320, height: 630 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(size)
    expect(await chart.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1)
  }
})

test('annotation shortcuts preserve draft text and allow recovery from static assertion errors', async ({
  page,
}) => {
  await open(page)
  const code = 'plot hi=high;\nplot lo=low;'
  await editor(page).fill(code)
  await field(page, 'Add drawing').selectOption({ label: 'Last close' })
  await expect(editor(page)).toHaveValue(/AddLabel\(yes,/)
  await click(page, 'Undo')
  await expect(editor(page)).toHaveValue(code)
  const cursor = () => editor(page).evaluate((el: HTMLTextAreaElement) => el.selectionStart)
  await expect(editor(page)).toBeFocused()
  expect(await cursor()).toBe(code.length)
  await editor(page).press('ArrowUp')
  expect(await cursor()).toBeLessThanOrEqual(code.indexOf('\n'))
  await editor(page).press('Control+/')
  await expect(editor(page)).toHaveValue('# plot hi=high;\nplot lo=low;')
  await editor(page).press('Control+/')
  await expect(editor(page)).toHaveValue(code)
  await field(page, 'Add drawing').selectOption({ label: 'Last close' })
  await click(page, 'Run test')
  await expect(page.locator('.sl-label')).toContainText('Last $')
  await editor(page).fill('input fast=10;\nAssert(fast<5,"Check fast length");\nplot p=close;')
  await click(page, 'Run test')
  await expect(page.locator('.sl-problem')).toContainText('Line 2 · Check fast length')
  await expect(page.locator('.sl-label')).toContainText('Last $')
  await click(page, 'Go to line')
  const selected = await editor(page).evaluate((el: HTMLTextAreaElement) =>
    el.value.slice(el.selectionStart, el.selectionEnd),
  )
  expect(selected).toBe('Assert(fast<5,"Check fast length");')
})

test('script chart styles keep underlying quotes and simulated fills stable while painting new bars', async ({
  page,
}) => {
  await open(page)
  const chart = page.locator('.sl-chart')
  const code = 'plot x=close;enter=BarNumber()==1;exit=BarNumber()==3;'
  await editor(page).fill(code)
  await click(page, 'Run test')
  const metrics = await page.locator('.sl-metrics').innerText()
  const quote = await chart.locator('.sl-legend').innerText()
  const price = quote.match(/O [\d.,]+ H [\d.,]+ L [\d.,]+ C [\d.,]+/)?.[0]
  expect(price).toBeTruthy()
  for (const style of ['AREA', 'LINE', 'BAR', 'CANDLE_TREND', 'HEIKIN_ASHI', 'CANDLE']) {
    await editor(page).fill(code + 'SetChartType(ChartType.' + style + ');')
    await click(page, 'Run test')
    await expect(chart.locator('[data-study-chart="' + style.toLowerCase() + '"]')).toHaveCount(1)
    await expect(chart.locator('.sl-legend')).toContainText(price!)
    expect(await page.locator('.sl-metrics').innerText()).toBe(metrics)
    if (style === 'AREA') await expect(chart.locator('path[fill-opacity]')).toHaveCount(1)
    if (style === 'BAR') await expect(chart.locator('[data-study-chart="bar"] path')).toHaveCount(120)
  }
  await example(page, 'Volume impulse')
  const paths = await chart.locator('[data-painting="histogram"] path').count()
  expect(paths).toBeGreaterThan(3)
  expect(paths).toBeLessThanOrEqual(33)
  await example(page, 'Breakout levels')
  await expect(chart.locator('[data-painting="line_vs_points"]')).toHaveCount(2)
  await screenshot(page, 'breakout')
  await editor(page).fill('HidePricePlot();plot a=close;plot b=close;plot c=close;')
  await click(page, 'Run test')
  await expect(chart.locator('[data-study-chart]')).toHaveCount(0)
  await click(page, 'Last values')
  const labels = await chart
    .locator('.sl-last')
    .evaluateAll((rows) => rows.map((el) => el.getBoundingClientRect().top).sort((a, b) => a - b))
  expect(labels).toHaveLength(3)
  expect(labels[2] - labels[0]).toBeGreaterThanOrEqual(40)
  await screenshot(page, 'last-values')
})
