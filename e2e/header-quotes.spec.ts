import { test, expect, type Page } from '@playwright/test'
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const tickers = (page: Page) => page.locator('.ribbon .benchmark strong')
test('default header shows complete desktop quotes and a pair per phone swipe', async ({ page }) => {
  await page.goto('/demo')
  await expect(tickers(page)).toHaveCount(6)
  await page.evaluate(() => document.fonts.ready)
  for (const width of [1920, 1600, 1440, 1366, 1280, 1261, 1111, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const ribbon = page.locator('.ribbon')
    await expect
      .poll(
        () =>
          ribbon.evaluate(
            (e) =>
              [...e.querySelectorAll('.benchmark')].filter((q) => {
                const rect = q.getBoundingClientRect()
                return rect.left >= -1 && rect.right <= e.clientWidth + 1
              }).length,
          ),
        { message: 'Complete header quotes at ' + width, timeout: 2000 },
      )
      .toBe(width >= 1024 ? 6 : 2)
    if (width >= 1024)
      expect(
        await ribbon.evaluate((e) => e.scrollWidth - e.clientWidth),
        String(width),
      ).toBeLessThanOrEqual(1)
  }
})
test('header quote drafts, duplicate checks, replacement, ordering and Overview share one list', async ({
  page,
}) => {
  await page.goto('/demo')
  const defaults = ['SPY', 'QQQ', 'DIA', 'IWM', 'GLD', 'VIX']
  await expect(tickers(page)).toHaveText(defaults)
  await btn(page, 'Edit header quotes').click()
  await page.getByLabel('Add a quote').fill('spy')
  await btn(page, 'Add').click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('SPY is already')
  await page.getByLabel('Add a quote').fill('msft')
  await btn(page, 'Add').click()
  await btn(page, 'Move MSFT up').click()
  await btn(page, 'Remove DIA header quote').click()
  await btn(page, 'Cancel').click()
  await expect(tickers(page)).toHaveText(defaults)
  await page.locator('.benchmark').first().click({ button: 'right' })
  await page.getByLabel('Replace SPY').fill('TSLA')
  await btn(page, 'Replace').click()
  await btn(page, 'Move TSLA down').click()
  await btn(page, 'Remove GLD header quote').click()
  await page.getByLabel('Show change').selectOption('net')
  await page.getByLabel('Mini charts').uncheck()
  await page.getByLabel('Add a quote').fill('META')
  await btn(page, 'Apply quotes').click()
  const changed = ['QQQ', 'TSLA', 'DIA', 'IWM', 'VIX', 'META']
  await expect(tickers(page)).toHaveText(changed)
  await expect(page.locator('.benchmark').first()).not.toContainText('%')
  await expect(page.locator('.benchmark svg')).toHaveCount(0)
  await page.reload()
  await expect(tickers(page)).toHaveText(changed)
  await page.locator('.benchmark').nth(0).dragTo(page.locator('.benchmark').nth(2))
  const moved = ['TSLA', 'DIA', 'QQQ', 'IWM', 'VIX', 'META']
  await expect(tickers(page)).toHaveText(moved)
  await btn(page, 'Open overview').click()
  await expect(page.locator('.qa-markets .qa-quote strong')).toHaveText(moved)
  await page.keyboard.press('Escape')
  await btn(page, 'Edit header quotes').click()
  await btn(page, 'Restore defaults').click()
  await btn(page, 'Apply quotes').click()
  await expect(tickers(page)).toHaveText(defaults)
})
test('long symbols and prices stay inside their own cells, with at most six small histories', async ({
  page,
}) => {
  const tickers12 = [
    'SPY',
    'QQQ',
    'DIA',
    'IWM',
    'GLD',
    'VIX',
    'BRK.B',
    'AVGO',
    'AAPL',
    'TSLA',
    'AMD',
    'ABCDEFGHIJ.ABCD',
  ]
  await page.addInitScript(
    (symbols) => localStorage.setItem('current.v1.header-quotes.v1.demo', JSON.stringify({ symbols })),
    tickers12,
  )
  await page.goto('/demo')
  await expect(tickers(page)).toHaveText(tickers12)
  await expect(page.locator('.benchmark svg')).toHaveCount(6)
  for (const width of [1440, 1111, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(tickers(page)).toHaveText(tickers12)
    const overlap = await page
      .locator('.ribbon')
      .evaluate((r) =>
        [...r.querySelectorAll('button.benchmark')]
          .filter((b) =>
            [...b.children]
              .filter((child) => child.getClientRects().length > 0)
              .some(
                (child) =>
                  child.getBoundingClientRect().right > b.getBoundingClientRect().right + 1 ||
                  child.getBoundingClientRect().left < b.getBoundingClientRect().left - 1,
              ),
          )
          .map((b) => b.textContent),
      )
    expect(overlap, String(width)).toEqual([])
  }
  await btn(page, 'Edit header quotes').click()
  const dlg = page.getByRole('dialog', { name: 'Header quotes' })
  await expect(dlg).toBeVisible()
  expect(await dlg.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  await btn(page, 'Remove ABCDEFGHIJ.ABCD header quote').click()
  await btn(page, 'Apply quotes').click()
  await expect(tickers(page)).toHaveCount(11)
})
