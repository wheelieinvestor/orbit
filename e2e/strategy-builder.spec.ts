import { test, expect, type Page } from '@playwright/test'

const click = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click()
const input = (p: Page, name: string) => p.getByLabel(name, { exact: true })

test('visual rules generate editable strategy code, preserve drafts and replay a separately scaled oscillator', async ({
  page,
}) => {
  await page.goto('/demo')
  await click(page, 'Tools')
  const code = input(page, 'Strategy script')
  await code.fill('plot saved = close;')
  await click(page, 'Condition builder')
  await input(page, 'Condition template').selectOption('MACD crossover')
  await input(page, 'Entry 1 lookback').fill('3')
  await click(page, 'Add entry condition')
  await input(page, 'Entry 2 left series').selectOption('RSI')
  await input(page, 'Entry 2 right series').selectOption('Value')
  await input(page, 'Entry 2 right value').fill('45')
  await input(page, 'Entry 2 left period').fill('251')
  await expect(page.getByRole('alert')).toContainText('250')
  await expect(page.getByRole('button', { name: 'Use script' })).toBeDisabled()
  await input(page, 'Entry 2 left period').fill('14')
  await expect(input(page, 'Generated script')).toContainText('within 3 bars')
  await click(page, 'Use script')
  await expect(code).toHaveValue(/declare lower;[\s\S]+\(RSI\(14\) > 45\)/)
  await click(page, 'Run test')
  await expect(page.locator('.sl-lower')).toBeVisible()
  await expect(page.locator('.sl-legend')).toContainText('primary')
  const canvas = page.locator('.sl-canvas')
  await expect(canvas.locator('path')).toHaveCount(2)
  await canvas.press('ArrowLeft')
  await expect(canvas).toHaveAttribute('aria-valuetext', /primary/)
  await canvas.press('Enter')
  await expect(page.getByRole('button', { name: 'End replay' })).toBeVisible()
  await click(page, 'Equity')
  await expect(page.locator('.sl-lower')).toHaveCount(0)
  await click(page, 'Price')
  await expect(page.locator('.sl-lower')).toBeVisible()
  await input(page, 'Load example').selectOption('custom')
  await expect(code).toHaveValue('plot saved = close;')
})

test('a generated scan waits for an explicit run and supports local symbols, sorting, filtering and inspection', async ({
  page,
}) => {
  const read: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('LOCAL')) read.push(r.url())
  })
  await page.goto('/demo')
  await click(page, 'Scan')
  await click(page, 'Study scan')
  await click(page, 'Condition builder')
  await input(page, 'Scan 1 left series').selectOption('Close')
  await input(page, 'Scan 1 comparison').selectOption('>')
  await input(page, 'Scan 1 right series').selectOption('Value')
  await input(page, 'Scan 1 right value').fill('10')
  await click(page, 'Apply to scan')
  await expect(page.locator('.sl-scan [role=status]')).toContainText('Ready')
  await input(page, 'Scan universe').selectOption('file')
  await input(page, 'Local history CSV').setInputFiles({
    name: 'local.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'symbol,time,open,high,low,close,volume\nLOCALB,2026-02-06,10,12,9,11,100\nLOCALA,2026-02-06,10,12,8,9,100',
    ),
  })
  await click(page, 'Scan symbols')
  const rows = page.locator('.sl-scan tbody tr')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('LOCALB')
  await click(page, 'Sort by Symbol')
  await expect(rows.first()).toContainText('LOCALA')
  await input(page, 'Signal filter').selectOption('Match')
  await expect(rows).toHaveCount(1)
  await click(page, 'LOCALB')
  await expect(page.locator('.sl-signal')).toHaveText('Match')
  await expect(page.locator('.sl-lower')).toBeVisible()
  expect(read).toEqual([])
})

test('mobile condition editor fits a narrow screen, retains valid settings and cancels cleanly', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/demo')
  await click(page, 'Tools')
  await click(page, 'Edit script')
  const code = input(page, 'Strategy script')
  const prior = await code.inputValue()
  await click(page, 'Condition builder')
  await input(page, 'Condition template').selectOption('RSI recovery')
  await click(page, 'Add entry condition')
  await expect(page.getByRole('button', { name: 'Add entry condition' })).toBeDisabled()
  await click(page, 'Remove Entry 3')
  const dialog = page.getByRole('dialog')
  expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true)
  await click(page, 'Cancel')
  await expect(code).toHaveValue(prior)
})
