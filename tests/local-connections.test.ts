import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOrbitServer } from '../scripts/http.ts'
import { Pace, transport } from '../scripts/local/transport.ts'
import { credentials, parseRead } from '../scripts/local/shape.ts'

const cleanup: (() => void)[] = []
afterEach(() => {
  vi.useRealTimers()
  for (const close of cleanup.splice(0)) close()
})
const inputs = { source: 'public', secret: 'test-only-input' } as const
const quotePath = { path: 'quotes?source=public&symbols=SPY' }
const publicReply = (symbol = 'SPY') =>
  Response.json({
    quotes: [
      {
        instrument: { symbol, type: 'EQUITY' },
        last: '42.5',
        lastTimestamp: '2026-03-10T14:15:00Z',
        bid: '42.3',
        ask: '42.6',
        outcome: 'SUCCESS',
        extra: 'private example',
      },
    ],
  })

async function harness(mock: typeof fetch, enabled = true) {
  const server = createOrbitServer(enabled, mock)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  cleanup.push(() => {
    server.closeAllConnections()
    server.close()
  })
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw Error('No port available')
  const origin = 'http://127.0.0.1:' + addr.port
  const session = randomBytes(32).toString('hex')
  const post = (resource: string, data: unknown = {}, headers: Record<string, string> = {}) =>
    fetch(origin + '/local/' + resource, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', 'x-orbit-session': session, ...headers },
      body: JSON.stringify(data),
    })
  return { origin, post }
}

describe('local data boundary', () => {
  it('keeps the demo-only server free of credential routes', async () => {
    const send = vi.fn<typeof fetch>()
    const { post, origin } = await harness(send, false)
    expect((await post('connect', inputs)).status).toBe(405)
    expect(await (await fetch(origin + '/demo')).text()).not.toContain('name="orbit-local"')
    expect(send).not.toHaveBeenCalled()
  })
  it('requires exact origin, JSON, a tab handle, a known path and a bounded input', async () => {
    const send = vi.fn<typeof fetch>()
    const { post, origin } = await harness(send)
    const invalidHeaders: Record<string, string>[] = [
      { origin: 'null' },
      { origin: origin + '.invalid' },
      { 'content-type': 'text/plain' },
      { 'x-orbit-session': '' },
    ]
    for (const extra of invalidHeaders) {
      expect((await post('connect', inputs, extra)).status).toBe(403)
    }
    expect((await fetch(origin + '/local/connect')).status).toBe(405)
    expect((await post('connect?key=x', inputs)).status).toBe(404)
    expect((await post('orders', {})).status).toBe(404)
    expect((await post('connect', { ...inputs, secret: 'a'.repeat(10000) })).status).toBe(400)
    expect((await post('connect', { ...inputs, url: 'https://example.invalid' })).status).toBe(400)
    expect(
      (await post('connect', { source: 'aries', clientId: 'invalid', secret: 'unused' })).status,
    ).toBe(400)
    expect(send).not.toHaveBeenCalled()
  })
  it('returns safe errors even for a provider that includes sensitive text', async () => {
    const { post } = await harness(async () =>
      Response.json({ message: 'private example', echo: inputs }, { status: 401 }),
    )
    const result = await post('connect', inputs)
    expect(result.status).toBe(401)
    expect(await result.json()).toEqual({ error: 'credentials' })
    expect((await post('read', quotePath)).status).toBe(401)
  })
  it('uses only the eligible account, isolates requests and drops a session on disconnect', async () => {
    const calls: string[] = []
    const { post } = await harness(async (input, init) => {
      const url = new URL(String(input))
      calls.push(url.pathname)
      if (init?.redirect !== 'error' || url.hostname !== 'api.public.com')
        throw Error('Unexpected provider')
      if (url.pathname.endsWith('/access-tokens'))
        return Response.json({ accessToken: 'test-only-token' })
      if (url.pathname.endsWith('/account'))
        return Response.json({
          accounts: [
            { accountType: 'OTHER', accountId: 'ignore' },
            { accountType: 'BROKERAGE', accountId: 'private-example', owner: 'private example' },
          ],
        })
      return publicReply()
    })
    const linked = await post('connect', inputs)
    expect(linked.headers.get('set-cookie')).toBeNull()
    expect(linked.headers.get('cache-control')).toBe('no-store')
    expect(await linked.json()).toEqual({ source: 'public' })
    expect(
      (await post('read', quotePath, { 'x-orbit-session': randomBytes(32).toString('hex') })).status,
    ).toBe(401)
    expect((await post('read', { path: 'quotes?source=aries&symbols=SPY' })).status).toBe(400)
    expect((await post('read', { path: 'orders?source=public&symbol=SPY' })).ok).toBe(false)
    const results = await Promise.all([post('read', quotePath), post('read', quotePath)])
    for (const response of results) {
      const text = await response.text()
      expect(text).not.toMatch(/private|test-only|ignore|secret|accessToken|owner/)
      expect(JSON.parse(text).data[0]).toMatchObject({ symbol: 'SPY', last: 42.5 })
    }
    expect(calls).toEqual([
      '/userapiauthservice/personal/access-tokens',
      '/userapigateway/trading/account',
      '/userapigateway/marketdata/private-example/quotes',
      '/userapigateway/marketdata/private-example/quotes',
    ])
    expect((await post('disconnect')).ok).toBe(true)
    expect((await post('read', quotePath)).status).toBe(401)
    expect(calls.length).toBe(4)
  })
  it('cancels a pending connection and invalidates late results', async () => {
    let observed: AbortSignal | undefined
    const { post } = await harness(async (_, init) => {
      observed = init?.signal ?? undefined
      await new Promise<void>((resolve) => observed!.addEventListener('abort', () => resolve()))
      return Response.json({ accessToken: 'test-only-token' })
    })
    const login = post('connect', inputs)
    await vi.waitFor(() => expect(observed).toBeDefined())
    expect((await post('disconnect')).status).toBe(200)
    expect((await login).ok).toBe(false)
    expect(observed?.aborted).toBe(true)
    expect((await post('read', quotePath)).status).toBe(401)
  })
  it('rejects ambiguous queries and never accepts an execution resource or a partner login', () => {
    for (const path of [
      'quotes?source=public&source=public&symbols=SPY',
      'quotes?source=public&symbols=SPY&url=https://example.invalid',
      'bars?source=public&symbol=../orders&interval=1d&session=regular',
      'portfolio?source=public&symbol=SPY',
      'chain?source=public&symbol=NVDA&expiration=2026-02-30',
      'expirations?source=public&symbol=../orders',
      'orders?source=public&symbol=SPY',
      'bars?source=public&symbol=SPX&interval=1m&session=extended',
      'quotes?source=public&symbols=' + Array(101).fill('SPY').join(','),
    ])
      expect(() => parseRead({ path }, 'public')).toThrow()
    expect(() =>
      credentials({ source: 'aries', clientId: 'partner', secret: 'test-only-input' }),
    ).toThrow()
  })
})

describe('token lifecycle and shared provider budget', () => {
  it('coalesces simultaneous token renewals and omits bearer tokens at exchange', async () => {
    vi.useFakeTimers()
    const seen: string[] = []
    let grants = 0
    const get = transport(
      { source: 'aries', clientId: 'ARI-PERSONAL-TK.test-only', secret: 'test-only-input' },
      new Pace(),
      new AbortController().signal,
      async (input, init) => {
        const auth = new Headers(init?.headers).get('Authorization')
        seen.push(auth ?? 'exchange')
        if (String(input).endsWith('/token'))
          return Response.json({ access_token: 'test-only-' + ++grants, expires_in: 900 })
        return Response.json({ status: 'OK' })
      },
    )
    const read = () => get('/v1/stocks/snapshot')
    const first = Promise.all([read(), read()])
    await vi.advanceTimersByTimeAsync(1000)
    await first
    await vi.advanceTimersByTimeAsync(875000)
    const next = Promise.all([read(), read()])
    await vi.advanceTimersByTimeAsync(1000)
    await next
    expect(seen).toEqual([
      'exchange',
      'Bearer test-only-1',
      'Bearer test-only-1',
      'exchange',
      'Bearer test-only-2',
      'Bearer test-only-2',
    ])
  })
  it('respects 429 Retry-After across sessions and slows subsequent requests', async () => {
    vi.useFakeTimers()
    const pace = new Pace()
    const signal = new AbortController().signal
    const send = vi.fn<typeof fetch>(
      async () => new Response(null, { status: 429, headers: { 'Retry-After': '120' } }),
    )
    const fetchQuote = () => transport(inputs, pace, signal, send)('/userapigateway/trading/account')
    await expect(fetchQuote()).rejects.toThrow('rate')
    await vi.advanceTimersByTimeAsync(119900)
    await expect(fetchQuote()).rejects.toThrow('rate')
    expect(send).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(100)
    await pace.wait(signal, false)
    const before = Date.now()
    const after = pace.wait(signal, false).then(() => Date.now())
    await vi.advanceTimersByTimeAsync(1000)
    expect((await after) - before).toBeGreaterThanOrEqual(520)
  })
})
