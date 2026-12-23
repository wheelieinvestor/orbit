import { test, expect, type Locator, type Page } from '@playwright/test'
const chart = (p: Page, n = 0) => p.locator('.ct-chart').nth(n)
const button = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
const levels = (p: Page, n = 0) => button(chart(p, n), 'Paper levels and orders')
const popup = (p: Page) => p.locator('.paper-chart-menu')
const field = (p: Page) => popup(p).getByLabel('Chart price', { exact: true })
const price = (p: Page) => p.getByLabel('Limit price', { exact: true })
const click = (p: Page, name: string) => button(p, name).click()
const issues = new WeakMap<Page, string[]>()
test.beforeEach(({ page }) => {
  const errors: string[] = []
  issues.set(page, errors)
  page.context().on('request', (r) => {
    const u = new URL(r.url())
    if (u.protocol === 'data:' || u.protocol === 'blob:') return
    if (
      u.hostname !== '127.0.0.1' ||
      r.method() !== 'GET' ||
      /^\/api\/(private|portfolio|trade|orders?)/.test(u.pathname)
    )
      errors.push(u.pathname)
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(6000)
})
test.afterEach(({ page }) => {
  expect(issues.get(page)).toEqual([])
})

async function context(page: Page) {
  const plot = chart(page).locator('.ct-chart-plot')
  await expect(plot.locator('canvas').first()).toBeVisible()
  const bounds = (await plot.boundingBox())!
  await plot.click({
    button: 'right',
    position: { x: Math.floor(bounds.width * 0.35), y: Math.floor(bounds.height * 0.4) },
  })
}
async function linePixels(page: Page) {
  return chart(page)
    .locator('.ct-chart-plot canvas')
    .evaluateAll((nodes) => {
      let total = 0
      for (const el of nodes as HTMLCanvasElement[]) {
        if (!el.width || !el.height) continue
        const rgba = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data
        for (let i = 0; i < rgba.length; i += 4)
          if (rgba[i] === 72 && rgba[i + 1] === 217 && rgba[i + 2] === 144) total++
      }
      return total
    })
}

test('context price is exact, staging leaves full screen and replay hides chart trading', async ({
  page,
}) => {
  await page.goto('/demo')
  const panel = chart(page)
  await button(panel, 'Full screen').click()
  await expect(panel).toHaveAttribute('data-screen', 'true')
  await context(page)
  await expect(popup(page)).toBeVisible()
  const chosen = await field(page).inputValue()
  expect(Number(chosen)).toBeGreaterThan(0)
  expect(chosen).toMatch(/^\d+(?:\.\d{1,4})?$/)
  await click(page, 'Stage buy limit')
  await expect(panel).not.toHaveAttribute('data-screen', 'true')
  await expect(price(page)).toHaveValue(chosen)
  await expect(button(page, '0 working')).toBeVisible()
  await button(panel, 'Full screen').click()
  await button(panel, 'Bar replay').click()
  await expect(levels(page)).toHaveCount(0)
  await context(page)
  await expect(popup(page)).toHaveCount(0)
  await button(panel, 'Bar replay').click()
  await expect(levels(page)).toBeVisible()
})

test('typed prices and grouped orders update chart markers only after paper confirmation', async ({
  page,
}) => {
  await page.goto('/')
  await levels(page).click()
  for (const wrong of ['1e3', '0', '184.01234', '-1']) {
    await field(page).fill(wrong)
    await expect(button(page, 'Stage buy limit')).toBeDisabled()
  }
  await field(page).fill('184.5123')
  await click(page, 'Stage buy limit')
  await expect(price(page)).toHaveValue('184.5123')
  await expect(button(page, '0 working')).toBeVisible()
  await click(page, 'Review paper buy · NVDA')
  await click(page, 'Confirm paper buy')
  await expect(button(page, '1 working')).toBeVisible()
  await expect.poll(() => linePixels(page)).toBeGreaterThan(20)
  await levels(page).click()
  const menu = popup(page)
  await expect(menu).toContainText('Paper buy 10 LMT')
  await menu.getByLabel('Working limits').uncheck()
  await expect(menu).not.toContainText('Paper buy 10 LMT')
  await expect.poll(() => linePixels(page)).toBe(0)
  await menu.getByLabel('Working limits').check()
  await button(menu, 'Use 184.5123 · Paper buy 10 LMT').click()
  await expect(field(page)).toHaveValue('184.5123')
  await click(page, 'Stage sell limit')
  await expect(button(page, 'Sell')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, 'Review paper sell · NVDA')).toBeDisabled()
  await expect(button(page, '1 working')).toBeVisible()
})

test('a pinned pane stages its own symbol and seeds a separate alert review', async ({ page }) => {
  await page.goto('/demo')
  await click(page, 'Chart setup')
  await page.getByLabel('Chart 2 pinned ticker').fill('aapl')
  await click(page, 'Apply setup')
  await levels(page, 1).click()
  await expect(popup(page)).toContainText('AAPL')
  await field(page).fill('217.1255')
  await click(page, 'Alert below')
  await expect(page.getByLabel('Alert condition')).toHaveValue('below')
  await expect(page.getByLabel('Alert price')).toHaveValue('217.1255')
  await expect(page.locator('.jr-alert-form .jr-top b')).toHaveText('AAPL')
  await click(page, 'Add alert')
  await page.keyboard.press('Escape')
  await levels(page, 1).click()
  await expect(popup(page)).toContainText('Alert last ↓')
  await field(page).fill('218.01')
  await click(page, 'Stage buy limit')
  await expect(page.getByLabel('Find a symbol', { exact: true })).toContainText('AAPL')
  await expect(price(page)).toHaveValue('218.01')
  await expect(button(page, 'Review paper buy · AAPL')).toBeEnabled()
  await expect(button(page, '0 working')).toBeVisible()
})

test('a detached pinned chart keeps alerts local and sends drafts to the main ticket', async ({
  page,
}) => {
  await page.goto('/')
  await click(page, 'Chart layout')
  const child = page.waitForEvent('popup')
  await page.getByText('Open linked chart', { exact: true }).click()
  const view = await child
  view.setDefaultTimeout(6000)
  await click(view, 'Pin NVDA')
  await page.locator('.ticker-row[data-symbol="AAPL"]').click()
  await expect(page.getByLabel('Find a symbol', { exact: true })).toContainText('AAPL')
  await levels(view).click()
  await field(view).fill('197.9008')
  await click(view, 'Alert above')
  await expect(view.getByLabel('Alert condition')).toHaveValue('above')
  await expect(view.getByLabel('Alert price')).toHaveValue('197.9008')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await view.keyboard.press('Escape')
  await levels(view).click()
  await field(view).fill('181.422')
  await click(view, 'Stage buy limit')
  await expect(price(page)).toHaveValue('181.422')
  await expect(button(page, 'Review paper buy · NVDA')).toBeVisible()
  await expect(button(page, '0 working')).toBeVisible()
  await view.close()
})

test('small touch charts keep price actions and tickets inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/demo')
  const toolbar = chart(page).locator('.ct-chart-tools')
  expect(await toolbar.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true)
  await levels(page).click()
  await field(page).fill('179.9001')
  for (const [width, height] of [
    [320, 568],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await expect
      .poll(() =>
        popup(page).evaluate((e) => {
          const b = e.getBoundingClientRect()
          return (
            b.x >= 0 &&
            b.right <= innerWidth &&
            b.y >= 0 &&
            b.bottom <= innerHeight &&
            e.scrollWidth <= e.clientWidth + 1
          )
        }),
      )
      .toBe(true)
  }
  await click(page, 'Stage buy limit')
  await expect(price(page)).toHaveValue('179.9001')
})

test('changing a followed symbol dismisses a detached price draft before it can cross into another ticker', async ({
  page,
}) => {
  await page.goto('/')
  await click(page, 'Chart layout')
  const child = page.waitForEvent('popup')
  await page.getByText('Open linked chart', { exact: true }).click()
  const view = await child
  await levels(view).click()
  await field(view).fill('180.12')
  await page.locator('.ticker-row[data-symbol="AAPL"]').click()
  await expect(view).toHaveTitle(/AAPL/)
  await expect(popup(view)).toHaveCount(0)
  await levels(view).click()
  await expect(field(view)).toHaveValue('')
  await expect(button(view, 'Stage buy limit')).toBeDisabled()
  await expect(button(page, '0 working')).toBeVisible()
  await view.close()
})
