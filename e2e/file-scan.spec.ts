import { test, expect } from '@playwright/test'

test('local market snapshots stay isolated from quote selection, storage and watchlists', async ({
  page,
}) => {
  await page.goto('/')
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  await btn('Scan').click()
  const search = page.getByLabel('Find symbol or name')
  await search.fill('AAPL')
  await expect(btn('Open AAPL options')).toBeVisible()
  await btn('Import CSV snapshot').click()
  const input = page.getByLabel('Local price CSV')
  const load = (csv: string) =>
    input.setInputFiles({ name: 'test.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await load('symbol,last\nFILEONLY,3\nfileonly,7')
  await expect(page.getByRole('alert')).toContainText('Duplicate symbol')
  const extra = Array.from({ length: 100 }, (_, i) => 'ZZ' + i + ',10,2').join('\n')
  await load('symbol,last,change %\nFILEONLY,108,8\n' + extra)
  await expect(page.getByText('Local CSV · 101 rows · Static')).toBeVisible()
  const table = page.getByRole('table', { name: 'Scan results' })
  await expect(table.locator('tbody tr')).toHaveCount(100)
  await btn('Next snapshot page').click()
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await page.getByLabel('Load scan').selectOption({ label: 'Up 3% or more' })
  await expect(table.locator('tbody tr')).toHaveCount(1)
  await expect(table).toContainText('FILEONLY')
  await expect(btn('Save results as watchlist')).toHaveCount(0)
  await expect(btn('Open FILEONLY options')).toHaveCount(0)
  const symbol = await page.locator('.symbol-lookup').innerText()
  await table.locator('tbody tr').dblclick()
  await expect(page.locator('.symbol-lookup')).toHaveText(symbol)
  await search.fill('FILEONLY')
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
    'FILEONLY',
  )
  await btn('Clear CSV snapshot').click()
  await expect(search).toHaveValue('AAPL')
  await expect(btn('Open AAPL options')).toBeVisible()
})
