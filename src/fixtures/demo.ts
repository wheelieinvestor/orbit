import type {
  Bar,
  Interval,
  MarketProvider,
  OptionContract,
  Quote,
  Session,
} from '../../shared/model.ts'
import { equityHistoryDays, openDate, regularMinutes } from '../../shared/sessions.ts'
import { names, isSymbol } from '../../shared/symbols.ts'

// A frozen invented session. Quotes, charts, volume, and chains share this clock and one price path.
export const DEMO_TIME = Date.parse('2026-12-17T20:42:00Z') / 1000
const DAY = 86400
const DAY_START = Math.floor(DEMO_TIME / DAY) * DAY
const EXPIRATIONS = [
  '2026-12-18',
  '2026-12-24',
  '2026-12-31',
  '2027-01-15',
  '2027-02-19',
  '2027-03-19',
  '2027-06-17',
]
const fixtures: Record<string, [number, number, number]> = {
  NVDA: [184.72, 3.46, 147.51],
  AAPL: [246.13, -0.72, 49.8],
  TSLA: [418.59, 2.83, 93.11],
  MSFT: [521.08, 0.74, 19.04],
  META: [698.44, -1.38, 21.9],
  AMZN: [228.34, 1.17, 37.8],
  GOOGL: [231.77, 0.86, 24.22],
  AMD: [211.56, 4.12, 65.73],
  AVGO: [354.22, 2.14, 22.45],
  PLTR: [147.2, -2.02, 63.9],
  NFLX: [126.39, -0.46, 32.98],
  COIN: [298.52, 3.92, 18.32],
  MSTR: [321.15, -3.28, 20.9],
  SOXL: [46.23, 5.32, 77.65],
  QQQ: [611.21, 1.23, 42.5],
  SPY: [683.45, 0.72, 62.55],
  IWM: [240.34, -0.29, 22.85],
  DIA: [478.21, 0.35, 3.4],
  VIX: [16.18, -4.53, 0],
  SPX: [6834.5, 0.73, 0],
  NDX: [25435.11, 1.32, 0],
  RUT: [2401.6, -0.27, 0],
  GLD: [350.26, -0.53, 9.38],
  TLT: [91.48, 0.38, 38.39],
  SOXX: [326.45, 1.94, 5.4],
  SMH: [357.5, 1.85, 5.2],
  TQQQ: [105.18, 3.67, 42],
  SQQQ: [18.62, -3.65, 70],
}
export function seed(input: string) {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) h = Math.imul(h ^ input.charCodeAt(i), 16777619)
  return () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0
    return h / 4294967296
  }
}
const round = (x: number, places = 2) => Math.round(x * 10 ** places) / 10 ** places
function fixture(symbol: string) {
  if (!isSymbol(symbol) || !Object.hasOwn(names, symbol)) return null
  const r = seed(symbol)
  const [last, pct, millions] = fixtures[symbol] ?? [
    round(r() * 280 + 40),
    round((r() - 0.46) * 7.5),
    round(1 + 40 * r()),
  ]
  return { last, previousClose: round(last / (1 + pct / 100)), volume: Math.round(millions * 1e6) }
}
function walk(
  symbol: string,
  time: number,
  len: number,
  open: number,
  last: number,
  volume: number,
  noise: number,
  step = 60,
): Bar[] {
  const r = seed(symbol + time)
  const weights = Array.from(
    { length: len },
    (_, i) => (r() + 0.2) * (0.6 + Math.abs(i / len - 0.5) ** 3 * 14),
  )
  const sum = weights.reduce((a, b) => a + b, 0)
  let walkPrice = 0
  const path = weights.map(() => (walkPrice += r() + r() + r() - 1.5))
  let remaining = volume,
    prev = open
  return path.map((n, i) => {
    const j = (i + 1) / len
    const close =
      i === len - 1
        ? last
        : round(Math.max(0.01, open + (last - open) * j + (n - j * walkPrice) * noise))
    const vol = i === len - 1 ? remaining : Math.min(remaining, Math.floor((weights[i] * volume) / sum))
    remaining -= vol
    const bar = {
      time: time + i * step,
      open: prev,
      close,
      high: round(Math.max(close, prev) + r() * noise * 0.85),
      low: Math.max(0.01, round(Math.min(close, prev) - r() * noise * 0.85)),
      volume: vol,
    }
    prev = close
    return bar
  })
}
const dateOf = (t: number) => new Date(t * 1000).toISOString().slice(0, 10)
function dayBars(symbol: string, from: number): Bar[] {
  const f = fixture(symbol)
  if (!f) return []
  const bars: Bar[] = []
  const rand = seed('daily' + symbol)
  let next = f.previousClose
  for (let t = DAY_START - DAY; t >= from; t -= DAY) {
    if (!openDate(dateOf(t))) continue
    const prev = round(next * (0.999 + (rand() + rand() - 1) * 0.031))
    const open = round(prev * (1 + (rand() - 0.5) * 0.008))
    const high = round(Math.max(open, next) * (1 + rand() * 0.011))
    const low = round(Math.min(open, next) * (1 - rand() * 0.011))
    bars.push({
      time: t,
      open,
      high,
      low,
      close: next,
      volume: Math.round(f.volume * (0.45 + rand() * 1.25)),
    })
    next = prev
  }
  return bars.reverse()
}
function pieces(symbol: string, day = DAY_START, session: Session = 'regular', prior?: Bar): Bar[] {
  const f = fixture(symbol)
  if (!f) return []
  const r = seed(symbol + day + 'open')
  const count = day === DAY_START ? 373 : regularMinutes(dateOf(day))
  const open = prior?.open ?? round(f.previousClose * (1 + (r() - 0.43) * 0.007))
  const regular = walk(
    symbol,
    day + 14 * 3600 + 1800,
    count,
    open,
    prior?.close ?? f.last,
    prior?.volume ?? f.volume,
    f.last * 0.0012,
  )
  if (session === 'regular') return regular
  const early = walk(
    symbol,
    day + 9 * 3600,
    330,
    round(open * (0.997 + r() * 0.005)),
    open,
    Math.round(f.volume * 0.06),
    f.last * 0.00042,
  )
  return [
    ...early,
    ...regular,
    ...(prior
      ? walk(
          symbol,
          day + 14 * 3600 + 1800 + count * 60,
          240,
          prior.close,
          round(prior.close * 0.998),
          Math.round(f.volume * 0.04),
          f.last * 0.00048,
        )
      : []),
  ]
}
export function aggregate(bars: Bar[], factor: number): Bar[] {
  const result: Bar[] = []
  for (let i = 0; i < bars.length; i += factor) {
    const group = bars.slice(i, i + factor)
    result.push({
      time: group[0].time,
      open: group[0].open,
      close: group.at(-1)!.close,
      high: Math.max(...group.map((b) => b.high)),
      low: Math.min(...group.map((b) => b.low)),
      volume: group.reduce((a, b) => a + (b.volume ?? 0), 0),
    })
  }
  return result
}
export function demoBars(symbol: string, interval: Interval, session: Session): Bar[] {
  const f = fixture(symbol)
  if (!f) return []
  const start = DAY_START - equityHistoryDays * DAY
  const monday = start - ((new Date(start * 1000).getUTCDay() + 6) % 7) * DAY
  const daily = dayBars(
    symbol,
    interval === '1w' ? monday : interval === '1d' ? start : DAY_START - 40 * DAY,
  )
  if (interval === '1d' || interval === '1w') {
    // Reconcile all overlapping daily and intraday histories, including shortened sessions.
    const days = daily.map((bar, i) =>
      i < daily.length - 19
        ? bar
        : {
            ...aggregate(pieces(symbol, bar.time, 'regular', bar), 390)[0],
            time: bar.time,
          },
    )
    const bars = [...days, { ...aggregate(pieces(symbol), 390)[0], time: DAY_START }]
    if (interval === '1d') return bars.map((b) => ({ ...b, time: b.time + 43200 }))
    const weeks = new Map<number, Bar[]>()
    for (const b of bars) {
      const key = b.time - (new Date(b.time * 1000).getUTCDay() - 1) * DAY
      weeks.set(key, [...(weeks.get(key) ?? []), b])
    }
    return Array.from(weeks, ([key, week]) => ({
      ...aggregate(week, 7)[0],
      time: key + 43200,
    }))
  }
  const size = { '1m': 1, '5m': 5, '15m': 15, '1h': 60 }[interval]
  const priorDays =
    interval === '1m' || session === 'extended' ? [] : daily.slice(interval === '1h' ? -19 : -4)
  const result: Bar[] = []
  for (const day of [...priorDays, undefined]) {
    const data = pieces(symbol, day?.time, session, day)
    if (session === 'extended') {
      for (const block of [data.slice(0, 330), data.slice(330, 720), data.slice(720)])
        result.push(...aggregate(block, size))
    } else result.push(...aggregate(data, size))
  }
  return result
}
export function demoQuote(symbol: string): Quote | null {
  const f = fixture(symbol)
  if (!f) return null
  const { high, low, open } = aggregate(pieces(symbol), 390)[0]
  const r = seed('spread' + symbol),
    half = Math.max(0.01, round(f.last * 0.00008))
  const tradable = f.volume > 0
  return {
    symbol,
    ...f,
    high,
    low,
    open,
    bid: tradable ? round(f.last - half) : null,
    ask: tradable ? round(f.last + half) : null,
    bidSize: tradable ? Math.floor(100 + r() * 1500) : null,
    askSize: tradable ? Math.floor(100 + r() * 1500) : null,
    lastTime: DEMO_TIME,
    bidTime: tradable ? DEMO_TIME : null,
    askTime: tradable ? DEMO_TIME : null,
  }
}
function cdf(x: number) {
  const z = Math.abs(x),
    k = 1 / (1 + 0.2316419 * z)
  const p =
    1 -
    0.39894228 *
      Math.exp(-0.5 * z * z) *
      k *
      (0.31938153 + k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + 1.330274429 * k))))
  return x < 0 ? 1 - p : p
}
export function demoChain(symbol: string, expiration: string): OptionContract[] {
  const f = fixture(symbol)
  if (!f || !EXPIRATIONS.includes(expiration)) return []
  const S = f.last,
    t =
      (Date.parse(
        expiration +
          (regularMinutes(expiration) === 210
            ? 'T18:00:00Z'
            : expiration >= '2027-03-14'
              ? 'T20:00:00Z'
              : 'T21:00:00Z'),
      ) /
        1000 -
        DEMO_TIME) /
      31536000,
    r = 0.04
  const step = S < 80 ? 1 : S < 300 ? 2.5 : S < 1000 ? 5 : 50
  const atm = Math.round(S / step) * step
  const rows: OptionContract[] = []
  for (let i = -30; i <= 30; i++) {
    const K = atm + i * step
    if (K <= 0) continue
    const iv = round(
      (['SPY', 'QQQ', 'IWM', 'DIA'].includes(symbol) ? 0.19 : 0.39) + 0.48 * Math.abs(1 - K / S),
      4,
    )
    const d1 = (Math.log(S / K) + (r + iv * iv * 0.5) * t) / (iv * Math.sqrt(t)),
      d2 = d1 - iv * Math.sqrt(t)
    const pdf = Math.exp(-d1 * d1 * 0.5) / Math.sqrt(2 * Math.PI)
    const discount = Math.exp(-r * t)
    for (const type of ['call', 'put'] as const) {
      const sign = type === 'call' ? 1 : -1
      const fair = sign * (S * cdf(sign * d1) - K * discount * cdf(sign * d2))
      const mid = round(Math.max(0.01, fair)),
        spread = round(Math.max(0.01, mid * 0.004))
      const random = seed(symbol + expiration + type + i)
      const weight = Math.exp(-Math.abs(i) / 7)
      rows.push({
        underlying: symbol,
        symbol:
          symbol +
          expiration.slice(2).replaceAll('-', '') +
          (sign === 1 ? 'C' : 'P') +
          String(Math.round(K * 1000)).padStart(8, '0'),
        expiration,
        type,
        strike: K,
        multiplier: 100,
        last: mid,
        bid: Math.max(0, round(mid - spread)),
        ask: round(mid + spread),
        iv,
        delta: round(sign * cdf(sign * d1), 5),
        gamma: round(pdf / (S * iv * Math.sqrt(t)), 6),
        theta: round(
          ((-S * pdf * iv) / (2 * Math.sqrt(t)) - sign * r * K * discount * cdf(sign * d2)) / 365,
          5,
        ),
        vega: round((S * pdf * Math.sqrt(t)) / 100, 5),
        volume: Math.floor(weight * random() * 15000),
        openInterest: Math.floor(weight * random() * 32000),
        lastTime: DEMO_TIME,
        bidTime: DEMO_TIME,
        askTime: DEMO_TIME,
      })
    }
  }
  return rows
}
export const demoProvider: MarketProvider = {
  async quotes(symbols) {
    return symbols.map(demoQuote).filter((q) => q !== null)
  },
  async bars(...args) {
    return demoBars(...args)
  },
  async expirations(symbol) {
    return fixture(symbol) ? EXPIRATIONS : []
  },
  async chain(...args) {
    return demoChain(...args)
  },
  async portfolio() {
    return { equity: 100000, cash: 100000, buyingPower: 100000, positions: [] }
  },
}
