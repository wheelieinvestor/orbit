import { expect, test } from '@playwright/test'
import { once } from 'node:events'
import { createOrbitServer } from '../scripts/http.ts'

// Only the upstream HTTP function is replaced. The browser, loopback API,
// provider clients, response parsing and workstation all run as shipped.
function fakeProvider(source: 'public' | 'aries') {
  const paths: string[] = []
  const problems: string[] = []
  const mock: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    const p = url.pathname
    paths.push(p)
    const body = JSON.parse(String(init?.body ?? '{}'))
    const auth = new Headers(init?.headers).get('authorization')
    if (url.origin !== 'https://api.' + source + '.com' || init?.redirect !== 'error')
      problems.push('destination')
    const pub = source === 'public'
    const now = Date.now()
    const at = new Date(now).toISOString()
    const expiration = '2030-01-18'
    if (p === '/v1/oauth2/token' || p === '/userapiauthservice/personal/access-tokens') {
      if (auth || init?.method !== 'POST') problems.push('exchange')
      if (
        pub
          ? body.secret !== 'test-only-input' || body.validityInMinutes !== 15
          : body.client_secret !== 'test-only-input' ||
            body.client_id !== 'ARI-PERSONAL-TK.test-only' ||
            body.grant_type !== 'client_credentials'
      )
        problems.push('inputs')
      return Response.json(
        pub ? { accessToken: 'test-only-token' } : { access_token: 'test-only-token', expires_in: 900 },
      )
    }
    if (auth !== 'Bearer test-only-token') problems.push('authentication')
    if (!pub && init?.method !== 'GET') problems.push('method')
    if (p === '/userapigateway/trading/account')
      return Response.json({ accounts: [{ accountType: 'BROKERAGE', accountId: 'private-example' }] })
    if (p === '/userapigateway/marketdata/private-example/quotes') {
      return Response.json({
        quotes: body.instruments.map((instrument: unknown) => ({
          instrument,
          outcome: 'SUCCESS',
          last: '212.37',
          lastTimestamp: at,
          bid: '212.35',
          ask: '212.39',
          bidTimestamp: at,
          askTimestamp: at,
          previousClose: '209.18',
          internal: 'discard-me',
        })),
      })
    }
    if (p === '/v1/stocks/snapshot')
      return Response.json({
        tickers: url.searchParams
          .get('tickers')!
          .split(',')
          .map((ticker) => ({
            ticker,
            prevDay: { close: 209.18 },
            lastTrade: { timestamp: now, price: 212.37 },
            lastQuote: { bidPrice: 212.35, askPrice: 212.39, timestamp: now },
            internal: 'discard-me',
          })),
      })
    if (p === '/v1/indices/search') return Response.json({ indices: [] })
    if (p === '/v1/indices/realtime/values') return Response.json({ items: [] })
    const candles = Array.from({ length: 80 }, (_, i) => ({
      t: Date.parse('2026-03-10T14:00Z') + i * 60000,
      o: 202,
      h: 216,
      l: 201,
      c: 208 + i / 20,
      v: 1250,
    }))
    if (p.startsWith('/userapigateway/historicdata/'))
      return Response.json({
        symbol: p.split('/')[4],
        regularMarket: {
          bars: candles.map((row) => ({
            timestamp: new Date(row.t).toISOString(),
            open: String(row.o),
            high: String(row.h),
            low: String(row.l),
            close: String(row.c),
            volume: row.v,
          })),
        },
      })
    if (p === '/v1/stocks/aggs')
      return Response.json({ ticker: url.searchParams.get('ticker'), results: candles })
    if (p.endsWith('/option-expirations'))
      return Response.json({ baseSymbol: body.instrument.symbol, expirations: [expiration] })
    if (p.endsWith('/expiry-dates'))
      return Response.json({ symbol: p.split('/')[3], expiryDates: [expiration] })
    const sides = ['call', 'put'].map((side) => ({
      side,
      symbol: 'NVDA300118' + (side === 'call' ? 'C' : 'P') + '00210000',
    }))
    if (p.endsWith('/option-chain')) {
      const [call, put] = sides.map(({ symbol }) => ({
        instrument: { type: 'OPTION', symbol },
        outcome: 'SUCCESS',
        bid: '4.65',
        ask: '4.74',
        last: '4.70',
        bidTimestamp: at,
        askTimestamp: at,
        optionDetails: { strikePrice: '210' },
      }))
      return Response.json({ baseSymbol: 'NVDA', calls: [call], puts: [put] })
    }
    if (p === '/v1/options/snapshot/chain/NVDA')
      return Response.json({
        results: sides.map(({ symbol, side }) => ({
          details: {
            ticker: 'O:' + symbol,
            contractType: side,
            expirationDate: expiration,
            strikePrice: 210,
            sharesPerContract: 100,
          },
          lastQuote: { bid: 4.65, ask: 4.74, lastUpdated: now },
          lastTrade: { price: 4.7, sipTimestamp: now },
        })),
      })
    problems.push('unrecognized route')
    return Response.json({}, { status: 404 })
  }
  return { mock, paths, problems }
}

for (const provider of ['Public', 'Aries'] as const) {
  test(
    provider + ' connects locally, loads quotes, candles and options, then disconnects',
    async ({ page, context }) => {
      const source = provider === 'Public' ? 'public' : 'aries'
      const { mock, paths, problems } = fakeProvider(source)
      const server = createOrbitServer(true, mock)
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const address = server.address()
      if (!address || typeof address === 'string') throw Error('No loopback port')
      const origin = 'http://127.0.0.1:' + address.port
      const leaks: string[] = []
      const responses: string[] = []
      const sensitive =
        /test-only-input|test-only-token|private-example|ARI-PERSONAL-TK\.test-only|discard-me/
      let tabId = ''
      page.on('request', (req) => {
        const url = new URL(req.url())
        if (url.origin !== origin || sensitive.test(req.url())) leaks.push('outbound')
        if (url.pathname === '/local/connect') tabId = req.headers()['x-orbit-session']
        else if (sensitive.test(req.postData() ?? '')) leaks.push('body')
      })
      page.on('response', async (r) => {
        if (!r.url().includes('/local/')) return
        const body = await r.text().catch(() => '')
        if (sensitive.test(body)) leaks.push('response')
        if (r.ok()) responses.push(body)
      })
      page.on('console', (m) => {
        if (sensitive.test(m.text())) leaks.push('console')
      })
      page.on('pageerror', () => leaks.push('page error'))
      const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
      try {
        await page.goto(origin + '/demo')
        if (source === 'aries') {
          await page.setViewportSize({ width: 390, height: 844 })
          await click('Workspace settings')
          await page.getByRole('button', { name: /Connect Aries/ }).click()
        } else {
          await click('Data source')
          await page.getByRole('button', { name: /Public.*API key/ }).click()
        }
        const dialog = page.getByRole('dialog', { name: 'Connect ' + provider })
        await expect(dialog).toBeVisible()
        await expect(dialog).toContainText('Paper orders only')
        expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
        if (source === 'aries') {
          await dialog.getByLabel('Personal client ID').fill('partner-not-personal')
          await dialog.getByLabel('Client secret').fill('test-only-input')
          await click('Connect Aries')
          await expect(dialog.getByRole('alert')).toContainText('personal client ID')
          await dialog.getByLabel('Personal client ID').fill('ARI-PERSONAL-TK.test-only')
        }
        const field = dialog.getByLabel(source === 'aries' ? 'Client secret' : 'Public API key')
        await expect(field).toHaveAttribute('type', 'password')
        await field.fill('test-only-input')
        expect(paths).toHaveLength(0)
        await click('Connect ' + provider)
        const desk = page.locator('.terminal')
        await expect(desk).toHaveAttribute('data-source', source)
        await expect(page.getByRole('button', { name: 'Data source' })).toHaveText(provider)
        await expect(desk).toContainText('212.37')
        if (source === 'aries') await page.setViewportSize({ width: 1440, height: 900 })
        await expect(page.locator('.ct-chart')).toHaveCount(3)
        await expect.poll(() => responses.some((body) => body.includes('"open":202'))).toBe(true)
        await click('Options')
        await expect(page.getByLabel('Expiration', { exact: true })).toHaveValue('2030-01-18')
        await expect(page.getByRole('button', { name: 'Buy 210 call at ask' })).toHaveText('4.74')
        const other = await context.newPage()
        await other.goto(origin + '/demo')
        await expect(other.locator('.terminal')).toHaveAttribute('data-source', 'demo')
        await other.close()
        const storage = await page.evaluate(() =>
          JSON.stringify([sessionStorage, localStorage, document.cookie]),
        )
        expect(tabId).toMatch(/^[a-f0-9]{64}$/)
        expect(sensitive.test(storage) || storage.includes(tabId)).toBe(false)
        const ended = page.waitForResponse(origin + '/local/disconnect')
        await click('Data source')
        await click('Disconnect ' + provider)
        expect((await ended).ok()).toBeTruthy()
        await expect(desk).toHaveAttribute('data-source', 'demo')
        const stale = await context.request.post(origin + '/local/read', {
          headers: { Origin: origin, 'X-Orbit-Session': tabId },
          data: { path: 'quotes?source=' + source + '&symbols=SPY' },
        })
        expect(stale.status()).toBe(401)
        expect(leaks).toEqual([])
        expect(problems).toEqual([])
      } finally {
        server.closeAllConnections()
        server.close()
      }
    },
  )
}

test('provider switches clear secrets, failures stay in demo, expired sessions require an explicit choice', async ({
  page,
}) => {
  const attempts: string[] = []
  const messages: string[] = []
  const server = createOrbitServer(true, async (input) => {
    const path = new URL(String(input)).pathname
    attempts.push(path)
    if (path.includes('/oauth2/'))
      return Response.json({ access_token: 'test-only-aries', expires_in: 900 })
    if (path.includes('/access-tokens'))
      return Response.json({ error_description: 'must never be displayed' }, { status: 401 })
    if (attempts.length === 3 && path.endsWith('/snapshot')) {
      return Response.json({
        tickers: [
          {
            ticker: 'SPY',
            lastTrade: { price: 200, timestamp: Date.now() },
            lastQuote: { bidPrice: 199, askPrice: 201, timestamp: Date.now() },
          },
        ],
      })
    }
    return Response.json({ error: 'must never be displayed' }, { status: 401 })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw Error('Missing address')
    page.on('pageerror', () => messages.push('Page error'))
    await page.goto('http://127.0.0.1:' + addr.port + '/demo')
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('Connect data').click()
    await page.getByLabel('Public API key').fill('test-only-input')
    await button('Aries').click()
    await expect(page.getByLabel('Client secret')).toHaveValue('')
    await button('Public').click()
    await expect(page.getByLabel('Public API key')).toHaveValue('')
    expect(attempts).toHaveLength(0)
    await page.getByLabel('Public API key').fill('test-only-input')
    await button('Connect Public').click()
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('rejected')
    await expect(page.getByLabel('Public API key')).toHaveValue('')
    await expect(page.locator('.terminal')).toHaveAttribute('data-source', 'demo')
    await button('Aries').click()
    await page.getByLabel('Personal client ID').fill('ARI-PERSONAL-TK.test-only')
    await page.getByLabel('Client secret').fill('test-only-input')
    await button('Connect Aries').click()
    await expect(page.getByRole('button', { name: 'Return to demo' })).toBeVisible()
    await expect(page.locator('.terminal')).toHaveCount(0)
    await expect(page.locator('body')).not.toContainText('must never be displayed')
    await button('Return to demo').click()
    await expect(page.locator('.terminal')).toHaveAttribute('data-source', 'demo')
    expect(messages).toEqual([])
  } finally {
    server.closeAllConnections()
    server.close()
  }
})
