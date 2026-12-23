import type { IncomingMessage, ServerResponse } from 'node:http'
import { ariesFeed } from './aries.ts'
import { publicFeed } from './public.ts'
import { previousSession } from './bars.ts'
import { Pace, transport } from './transport.ts'
import {
  credentials,
  fail,
  FeedError,
  parseRead,
  type Read,
  type Feed,
  type MarketData,
} from './shape.ts'
import type { DataResponse } from '../../shared/model.ts'

type Provider = ReturnType<typeof ariesFeed> | Awaited<ReturnType<typeof publicFeed>>
const idle = 20 * 60_000
const lifetime = 8 * 60 * 60_000
const ttl = { quotes: 1500, bars: 8000, close: 60000, expirations: 120000, chain: 5000 }

async function lookup(provider: Provider, query: Read): Promise<MarketData> {
  switch (query.name) {
    case 'quotes':
      return provider.quotes(query.symbols)
    case 'expirations':
      return provider.expirations(query.symbol)
    case 'chain':
      return provider.chain(query.symbol, query.expiration)
    case 'bars':
      return provider.bars(query.symbol, query.interval, query.session)
    case 'close':
      return previousSession(query.symbol, await provider.bars(query.symbol, '1d', 'regular'))
  }
}

// No provider responses or market data are shared between credentials.
function reader(provider: Provider, source: Feed) {
  const entries = new Map<string, { until: number; pending: Promise<DataResponse<MarketData>> }>()
  return async (query: Read) => {
    const key = JSON.stringify(query)
    const current = entries.get(key)
    if (current && current.until > Date.now()) return current.pending
    for (const [id, entry] of entries) if (entry.until <= Date.now()) entries.delete(id)
    if (entries.size >= 48) {
      const expired = [...entries].find(([, v]) => Number.isFinite(v.until))
      if (!expired) fail('rate')
      entries.delete(expired[0])
    }
    const entry = {
      until: Infinity,
      pending: lookup(provider, query).then((data) => {
        entry.until = Date.now() + ttl[query.name]
        return { source, at: Math.floor(Date.now() / 1000), data }
      }),
    }
    entries.set(key, entry)
    try {
      return await entry.pending
    } catch (error) {
      entries.delete(key)
      throw error
    }
  }
}

type Tab = {
  source: Feed
  controller: AbortController
  end: number
  last: number
  read?: ReturnType<typeof reader>
}
async function json(req: IncomingMessage) {
  const length = Number(req.headers['content-length'])
  if (
    !Number.isInteger(length) ||
    length < 2 ||
    length > 8192 ||
    req.headers['transfer-encoding'] ||
    req.headers['content-encoding']
  )
    fail('input')
  const chunks: Buffer[] = []
  let size = 0
  for await (const data of req) {
    size += data.length
    if (size > length) fail('input')
    chunks.push(data)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    fail('input')
  }
}

export function localMarkets(origin: string, send: typeof fetch = fetch) {
  const paces = { public: new Pace(), aries: new Pace() }
  const tabs = new Map<string, Tab>()
  function drop(id: string) {
    const tab = tabs.get(id)
    tabs.delete(id)
    tab?.controller.abort()
  }
  function expire() {
    const now = Date.now()
    for (const [id, tab] of tabs) if (now >= tab.end || now - tab.last >= idle) drop(id)
  }
  const timer = setInterval(expire, 30_000)
  timer.unref()

  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    const reply = (status: number, body: unknown) => {
      if (res.destroyed) return
      res.writeHead(status)
      res.end(JSON.stringify(body))
    }
    if (req.method !== 'POST') return reply(405, { error: 'input' })
    const id = req.headers['x-orbit-session']
    if (
      req.headers.host !== new URL(origin).host ||
      req.headers.origin !== origin ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') ||
      req.headers['content-type'] !== 'application/json' ||
      typeof id !== 'string' ||
      !/^[0-9a-f]{64}$/.test(id)
    )
      return reply(403, { error: 'input' })
    if (!['/local/connect', '/local/disconnect', '/local/read'].includes(req.url ?? ''))
      return reply(404, { error: 'unsupported' })
    let owned: Tab | undefined
    try {
      const body = await json(req)
      expire()
      if (req.url === '/local/disconnect') {
        drop(id)
        return reply(200, { disconnected: true })
      }
      if (req.url === '/local/connect') {
        if (tabs.has(id)) fail('input')
        if (tabs.size >= 8) fail('rate')
        const keys = credentials(body)
        const controller = new AbortController()
        const tab: Tab = {
          source: keys.source,
          controller,
          last: Date.now(),
          end: Date.now() + lifetime,
        }
        owned = tab
        tabs.set(id, tab)
        res.once('close', () => {
          if (!res.writableFinished && tabs.get(id) === tab) drop(id)
        })
        const request = transport(keys, paces[keys.source], controller.signal, send)
        const provider = keys.source === 'public' ? await publicFeed(request) : ariesFeed(request)
        // Successful authentication alone does not establish quote permissions.
        await provider.quotes(['SPY'])
        controller.signal.throwIfAborted()
        tab.read = reader(provider, keys.source)
        return reply(200, { source: keys.source })
      }
      const tab = tabs.get(id)
      if (!tab?.read) fail('expired')
      const query = parseRead(body, tab.source)
      owned = tab
      tab.last = Date.now()
      const result = await tab.read(query)
      if (tab.controller.signal.aborted || Date.now() >= tab.end) fail('expired')
      return reply(200, result)
    } catch (error) {
      const code = error instanceof FeedError ? error.code : 'unavailable'
      if (
        owned &&
        tabs.get(id) === owned &&
        (req.url === '/local/connect' || code === 'expired' || code === 'credentials')
      )
        drop(id)
      return reply(
        code === 'rate'
          ? 429
          : code === 'expired' || code === 'credentials'
            ? 401
            : code === 'input'
              ? 400
              : code === 'denied'
                ? 403
                : 422,
        { error: code },
      )
    }
  }
  return {
    handle,
    close() {
      clearInterval(timer)
      for (const id of tabs.keys()) drop(id)
    },
  }
}
