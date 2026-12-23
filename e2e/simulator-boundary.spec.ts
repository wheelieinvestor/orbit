import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('the desktop rejects hosted account, order, callback and deployment routes', async ({
  request,
}) => {
  const home = await request.get('/demo')
  expect(home.ok()).toBe(true)
  expect(home.headers()['content-security-policy']).toContain("connect-src 'self'")
  expect(home.headers()['set-cookie']).toBeUndefined()
  expect((await request.get('/licenses/NOTICE.txt')).ok()).toBeTruthy()
  for (const route of [
    '/desk',
    '/connect',
    '/public',
    '/public/desk',
    '/welcome',
    '/live',
    '/auth/callback',
    '/api/status',
    '/api/orders',
    '/public-api/renew',
    '/package.json',
    '/.env',
    '/src/main.tsx',
  ]) {
    expect((await request.get(route)).status(), route).toBe(404)
    expect((await request.post(route)).status(), route).toBe(405)
  }
  expect((await request.get('/demo', { headers: { Origin: 'https://example.invalid' } })).status()).toBe(
    403,
  )
})

test('workspace settings serve the license and credits locally without redirects', async ({
  page,
  request,
}) => {
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Workspace settings', exact: true }).click()
  for (const [name, file] of [
    ['Apache 2.0 license', 'LICENSE'],
    ['Project credits', 'NOTICE'],
  ]) {
    const link = page.getByRole('link', { name, exact: true })
    await expect(link).toBeVisible()
    const url = new URL(await link.evaluate((a: HTMLAnchorElement) => a.href))
    expect(url.origin).toBe(new URL(page.url()).origin)
    const response = await request.get(url.href, { maxRedirects: 0 })
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toContain('text/plain')
    expect(await response.text()).toBe(await readFile(file, 'utf8'))
  }
})

test('a stale provider setting and URL cannot connect an account or route a paper order', async ({
  page,
  baseURL,
}) => {
  const unexpected: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (
      url.origin !== baseURL ||
      req.method() !== 'GET' ||
      !/^\/(demo$|orbit\.svg$|assets\/)/.test(url.pathname)
    ) {
      unexpected.push(req.method() + ' ' + url.pathname)
    }
  })
  page.on('websocket', () => unexpected.push('WebSocket'))
  await page.addInitScript(() => localStorage.setItem('current.v1.source', JSON.stringify('aries')))
  await page.goto('/demo?source=public#account')
  await expect(page.locator('.terminal')).toHaveAttribute('data-source', 'demo')
  await expect(page.locator('.ct-chart')).toHaveCount(3)
  await expect(page.locator('input[type="password"],form[method="post" i]')).toHaveCount(0)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('Data source')
  await expect(page.getByText('Simulated market data', { exact: true })).toBeVisible()
  await expect(page.getByText(/Live order ticket|Add read-only access/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Public.*API key/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Aries.*ID \+ secret/ })).toBeVisible()
  await expect(page.locator('input[type="password"]')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await click('Ticket')
  await click('Review paper buy · NVDA')
  await click('Confirm paper buy')
  await click('Open Message Center')
  await expect(page.getByRole('dialog', { name: 'Message Center' })).toContainText('Filled · Paper buy')
  await page.keyboard.press('Escape')
  await click('Trade')
  await expect(page.getByRole('button', { name: /^Buy .+ call at ask/ }).first()).toBeAttached()
  await click('Monitor')
  await expect(page.getByRole('button', { name: 'Activity and Positions', exact: true })).toBeVisible()
  await expect(page.getByText('Aries Account', { exact: true })).toHaveCount(0)
  expect(unexpected).toEqual([])
})
