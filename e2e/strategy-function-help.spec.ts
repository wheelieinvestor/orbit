import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const editor = (page: Page) => page.getByLabel('Strategy script', { exact: true })
const help = (page: Page) => page.getByRole('dialog', { name: 'Function help' })
const search = (page: Page) => help(page).getByLabel('Search functions')
const detail = (page: Page) => help(page).getByRole('region', { name: 'Function details' })
async function open(page: Page, phone = false) {
  if (phone) await page.setViewportSize({ width: 320, height: 630 })
  await page.goto('/demo')
  await button(page, 'Tools').click()
  await expect(page.locator('.sl-metrics')).toBeVisible()
  if (phone) await button(page, 'Edit script').click()
  await expect(editor(page)).toBeVisible()
}
async function inspect(page: Page, name: string) {
  if (process.env.LANE_DIR)
    await page.screenshot({ path: process.env.LANE_DIR + '/function-' + name + '.jpg', quality: 70 })
}

test('ranked searches, keyboard selection, cursor edits and undo leave the applied test intact', async ({
  page,
}) => {
  await open(page)
  const text = 'plot result = close;'
  await editor(page).fill(text)
  const before = await page.locator('.sl-metrics').innerText()
  await editor(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(14, 19))
  await button(page, 'Function help').click()
  await expect(search(page)).toBeFocused()
  await expect(search(page)).toHaveValue('close')
  await search(page).fill('Average')
  await expect(detail(page).getByRole('heading')).toHaveText('Average')
  await search(page).press('ArrowDown')
  await expect(button(page, 'Average')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(button(page, 'Average')).not.toBeFocused()
  await page.keyboard.press('Home')
  await expect(button(page, 'Average')).toBeFocused()
  await button(page, 'Insert expression').click()
  await expect(help(page)).toHaveCount(0)
  await expect(editor(page)).toBeFocused()
  await expect(editor(page)).toHaveValue('plot result = Average(close, 20);')
  await button(page, 'Undo').click()
  await expect(editor(page)).toHaveValue(text)
  expect(
    await editor(page).evaluate((el: HTMLTextAreaElement) =>
      el.value.slice(el.selectionStart, el.selectionEnd),
    ),
  ).toBe('close')
  await button(page, 'Function help').click()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Function help')).toBeFocused()
  expect(await page.locator('.sl-metrics').innerText()).toBe(before)
})

test('replace a rejected retrospective signal with a runnable channel, inspect and rewind the fit', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await open(page)
  const text = 'plot scan = InertiaAll(close, 30) > close;'
  await editor(page).fill(text)
  await button(page, 'Run test').click()
  await expect(page.locator('.sl-problem')).toContainText('InertiaAll is for drawings only')
  await button(page, 'Function help').click()
  await expect(search(page)).toHaveValue('InertiaAll')
  await expect(detail(page).getByRole('heading')).toHaveText('InertiaAll')
  await expect(detail(page)).toContainText('Drawings only')
  await inspect(page, 'desktop')
  await button(page, 'Use example').click()
  await expect(editor(page)).toHaveValue(/StErrAll\(close/)
  await expect(page.locator('.sl-problem')).toHaveCount(0)
  await expect(page.locator('.sl-note')).toContainText('Run test to apply edits')
  await button(page, 'Undo').click()
  await expect(editor(page)).toHaveValue(text)
  await page.getByLabel('Load example', { exact: true }).selectOption('Fitted channel')
  await button(page, 'Run test').click()
  const chart = page.locator('.sl-chart')
  const fit = chart.locator('.sl-label').first()
  await expect(fit).toContainText(/Fit [\d.]+/)
  const last = await fit.innerText()
  await expect(chart.locator('.sl-label').last()).toContainText(/Week \d+/)
  await expect(chart.locator('.sl-cloud path').first()).toBeVisible()
  await button(page, 'Replay').click()
  const cursor = page.getByLabel('Replay bar', { exact: true })
  await cursor.press('Home')
  await expect(fit).toHaveText('Fit N/A')
  await expect(chart.locator('.sl-cloud path')).toHaveCount(0)
  await cursor.press('End')
  await expect(fit).toHaveText(last)
  await expect(chart.locator('.sl-cloud path').first()).toBeVisible()
  await expect(chart.locator('svg').first()).not.toHaveAttribute('viewBox', /NaN|Infinity/)
  expect(errors).toEqual([])
})

test('phone users can recover from unsupported syntax, filter, search and run a formula without sideways overflow', async ({
  page,
}) => {
  await open(page, true)
  await editor(page).fill('plot x=GetPortfolioValue();')
  await button(page, 'Run test').click()
  await expect(page.locator('.sl-problem')).toContainText('Unknown function')
  await button(page, 'Function help').click()
  await expect(search(page)).toHaveValue('getportfoliovalue')
  await expect(help(page)).toContainText('No matching topics')
  await button(page, 'Clear filters').click()
  await help(page).getByLabel('Function category').selectOption('Drawings')
  await search(page).fill('StDevAll')
  await expect(detail(page).getByRole('heading')).toHaveText('StDevAll')
  await expect(button(page, 'Use example')).toBeInViewport({ ratio: 1 })
  await inspect(page, 'phone')
  for (const size of [
    { width: 320, height: 630 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(size)
    expect(await help(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(1)
  }
  await page.setViewportSize({ width: 320, height: 630 })
  await help(page).getByLabel('Function category').selectOption('Math')
  await search(page).fill('IsInfinite')
  await button(page, 'Use example').click()
  await expect(editor(page)).toHaveValue(/if IsInfinite\(ratio\)/)
  await button(page, 'Run test').click()
  await expect(page.locator('.sl-chart .sl-legend')).toContainText('safe')
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(1)
})
