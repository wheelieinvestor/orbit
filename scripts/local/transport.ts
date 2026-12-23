import { setTimeout as delay } from 'node:timers/promises'
import { type Credentials, type Feed, type Row, fail, record, FeedError } from './shape.ts'

const origins = { public: 'https://api.public.com', aries: 'https://api.aries.com' }
const authPaths = { public: '/userapiauthservice/personal/access-tokens', aries: '/v1/oauth2/token' }

// One queue per provider for the entire process. Reconnecting never resets a cooldown.
export class Pace {
  private next = 0
  private blocked = 0
  private gap = 260
  private queue = Promise.resolve()
  private waiting = 0
  private nextLogin = 0
  async wait(signal: AbortSignal, login: boolean) {
    if (this.waiting >= 24 || Date.now() < this.blocked) fail('rate')
    this.waiting++
    const job = this.queue.then(async () => {
      signal.throwIfAborted()
      const now = Date.now()
      if (now < this.blocked || (login && now < this.nextLogin)) fail('rate')
      if (now < this.next) await delay(this.next - now, undefined, { signal })
      if (Date.now() < this.blocked) fail('rate')
      if (Date.now() > this.blocked + 300_000) this.gap = 260
      this.next = Date.now() + this.gap
      if (login) this.nextLogin = Date.now() + 2000
    })
    this.queue = job.catch(() => {})
    try {
      await job
    } finally {
      this.waiting--
    }
  }
  throttle(headers: Headers) {
    const raw = headers.get('Retry-After') ?? ''
    const now = Date.now()
    const wait = /^\d+$/.test(raw)
      ? Number(raw) * 1000
      : Date.parse(raw) - (Date.parse(headers.get('Date') ?? '') || now)
    if (now >= this.blocked) this.gap = Math.min(4160, this.gap * 2)
    this.blocked = Math.max(
      this.blocked,
      now + Math.max(this.gap * 120, Number.isFinite(wait) ? wait : 0),
    )
  }
}

async function readJson(response: Response, max: number) {
  const reader = response.body?.getReader()
  if (!reader) fail('invalid')
  const decoder = new TextDecoder()
  let size = 0,
    text = ''
  try {
    if (Number(response.headers.get('content-length')) > max) fail('invalid')
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > max) fail('invalid')
      text += decoder.decode(value, { stream: true })
    }
    const parsed: unknown = JSON.parse(text + decoder.decode())
    if (!record(parsed)) fail('invalid')
    return parsed
  } catch {
    await reader.cancel().catch(() => {})
    fail('invalid')
  }
}

// Defense in depth for a credential that may have more rights than this application needs.
function permitted(feed: Feed, path: string, post: boolean) {
  if (feed === 'public') {
    if (post)
      return /^\/userapigateway\/marketdata\/[A-Za-z0-9_-]{1,128}\/(?:quotes|option-chain|option-expirations)$/.test(
        path,
      )
    return (
      path === '/userapigateway/trading/account' ||
      /^\/userapigateway\/historicdata\/(?:INDEX|EQUITY)\/[A-Z][A-Z0-9.-]*\/[A-Z_]+\/[A-Z_]+$/.test(path)
    )
  }
  return (
    !post &&
    (/^\/v1\/(?:marketdata\/equities\/details|stocks\/(?:snapshot|aggs)|indices\/(?:realtime\/values|chart-bars|search))$/.test(
      path,
    ) ||
      /^\/v1\/options\/(?:[A-Z][A-Z0-9.-]*\/expiry-dates|snapshot\/chain\/[A-Z][A-Z0-9.-]*)$/.test(path))
  )
}
export type RequestMarket = (path: string, body?: Row) => Promise<Row>

export function transport(keys: Credentials, pace: Pace, signal: AbortSignal, send: typeof fetch) {
  const provider: Feed = keys.source
  let lease: { token: string; until: number } | undefined
  let renewing: Promise<string> | undefined

  async function call(path: string, body?: Row, bearer?: string) {
    const login = !bearer
    const url = new URL(path, origins[provider])
    if (
      url.origin !== origins[provider] ||
      url.username ||
      url.password ||
      url.hash ||
      (login && path !== authPaths[provider])
    )
      fail('input')
    await pace.wait(signal, login)
    signal.throwIfAborted()
    const deadline = AbortSignal.timeout(10_000)
    try {
      const response = await send(url.href, {
        method: body ? 'POST' : 'GET',
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Orbit-Local/1.0',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.any([signal, deadline]),
      })
      if (!response.ok) {
        void response.body?.cancel().catch(() => {})
        if (response.status === 429) {
          pace.throttle(response.headers)
          fail('rate')
        }
        if (login && [400, 401, 403].includes(response.status)) fail('credentials')
        if (response.status === 401) fail('expired')
        if (response.status === 403) fail('denied')
        if (response.status === 404 || response.status === 400) fail('unsupported')
        fail('unavailable')
      }
      return await readJson(response, login ? 64 * 1024 : 12 * 1024 * 1024)
    } catch (error) {
      if (signal.aborted) fail('expired')
      if (deadline.aborted) fail('timeout')
      if (error instanceof FeedError) throw error
      fail('unavailable')
    }
  }

  async function exchange() {
    const start = Date.now()
    const data = await call(
      authPaths[provider],
      keys.source === 'public'
        ? { secret: keys.secret, validityInMinutes: 15 }
        : { grant_type: 'client_credentials', client_id: keys.clientId, client_secret: keys.secret },
    )
    const token = provider === 'public' ? data.accessToken : data.access_token
    const ttl = provider === 'public' ? 900 : Number(data.expires_in ?? 900)
    if (
      typeof token !== 'string' ||
      !/^[a-zA-Z0-9._~+/=-]{1,16384}$/.test(token) ||
      !Number.isFinite(ttl) ||
      ttl <= 30
    )
      fail('invalid')
    lease = { token, until: start + (Math.min(ttl, 900) - 30) * 1000 }
    return token
  }
  const request: RequestMarket = async (path, body) => {
    if (
      !path.startsWith('/') ||
      path.includes('\\') ||
      path.includes('#') ||
      !permitted(provider, path.split('?')[0], body !== undefined)
    )
      fail('input')
    const token =
      lease && lease.until > Date.now()
        ? lease.token
        : await (renewing ??= exchange().finally(() => {
            renewing = undefined
          }))
    return call(path, body, token)
  }
  return request
}
