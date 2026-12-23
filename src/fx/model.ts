export const cities = {
  USD: ['New York', 'America/New_York'],
  EUR: ['Frankfurt', 'Europe/Berlin'],
  JPY: ['Tokyo', 'Asia/Tokyo'],
  GBP: ['London', 'Europe/London'],
  CHF: ['Zurich', 'Europe/Zurich'],
  CAD: ['Toronto', 'America/Toronto'],
  AUD: ['Sydney', 'Australia/Sydney'],
  NZD: ['Wellington', 'Pacific/Auckland'],
} as const
export type Currency = keyof typeof cities
export const currencies = Object.keys(cities) as Currency[]
const marketOrder: Currency[] = ['EUR', 'GBP', 'AUD', 'NZD', 'USD', 'CAD', 'CHF', 'JPY']
export const pairs = marketOrder.flatMap((base, i) =>
  marketOrder.slice(i + 1).map((counter) => base + '/' + counter),
)
export const convention = (a: Currency, b: Currency) =>
  marketOrder.indexOf(a) < marketOrder.indexOf(b) ? a + '/' + b : b + '/' + a

// Each observation uses the same numeraire, timestamp and reference.
// Quotes are snapshots, not bid/ask offers or permission to convert.
type Prices = Record<Currency, number>
export interface Snapshot {
  asOf: string
  reference: string
  current: Prices
  previous: Prices
}
export const example: Snapshot = {
  asOf: '2026-12-17T20:42:00Z',
  reference: '2026-12-17T06:00:00Z',
  current: {
    USD: 1,
    EUR: 1.08532,
    GBP: 1.27416,
    AUD: 0.64283,
    NZD: 0.585,
    CHF: 1.12685,
    CAD: 0.70267,
    JPY: 0.0064814,
  },
  previous: {
    USD: 1,
    EUR: 1.08121,
    GBP: 1.27581,
    AUD: 0.64856,
    NZD: 0.58048,
    CHF: 1.12315,
    CAD: 0.70569,
    JPY: 0.0065391,
  },
}
export function rate(snapshot: Snapshot, base: Currency, counter: Currency) {
  const current = snapshot.current[base] / snapshot.current[counter]
  const previous = snapshot.previous[base] / snapshot.previous[counter]
  return {
    base,
    counter,
    current,
    previous,
    change: current - previous,
    percent: 100 * (current / previous - 1),
    pair: convention(base, counter),
  }
}
export function conventionalRate(data: Snapshot, pair: string) {
  if (!pairs.includes(pair)) throw Error('Select a listed FX pair.')
  const [base, counter] = pair.split('/') as Currency[]
  return rate(data, base, counter)
}
const local = new Map<string, Intl.DateTimeFormat>()
export function localTime(code: Currency, asOf: string) {
  const [city, zone] = cities[code]
  let fmt = local.get(zone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    local.set(zone, fmt)
  }
  return city + ' · ' + fmt.format(new Date(asOf))
}
export const fxPrice = (n: number) =>
  n.toLocaleString('en-US', {
    minimumFractionDigits: 4,
    maximumSignificantDigits: 8,
    minimumSignificantDigits: 6,
  })
export const signedPct = (n: number) =>
  (n > 0 ? '+' : '') +
  n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: Math.abs(n) < 0.01 ? 6 : 2,
  }) +
  '%'

export interface Swap {
  date: string
  pair: string
  close: number
  long: string
  short: string
}

export const ratesHeader = 'date,pair,close,longUSDPerUnit,shortUSDPerUnit'
export const spotHeader = 'asOfUTC,referenceUTC,currency,usdPerUnit,referenceUsdPerUnit'
export const limitBytes = 512 * 1024
function rows(text: string, header: string, limit: number) {
  if (text.length > limitBytes) throw Error('Choose a CSV file up to 512 KiB.')
  const lines = text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
  if (lines[0] !== header) throw Error('Use the unmodified template header.')
  if (lines.length < 2 || lines.length > limit + 1)
    throw Error('Include between 1 and ' + limit + ' data rows.')
  return lines.slice(1).map((line, i) => {
    const fields = line.split(',').map((field) => field.trim())
    if (fields.length !== 5 || line.length > 160)
      throw Error('Check the five fields on line ' + (i + 2) + '.')
    return fields
  })
}
function timestamp(s: string) {
  if (!/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(s)) return false
  const ms = Date.parse(s)
  return Number.isFinite(ms) && new Date(ms).toISOString() === s.slice(0, -1) + '.000Z'
}
const price = (s: string) =>
  /^(?:0|[1-9]\d{0,5})(?:\.\d{1,10})?$/.test(s) && Number(s) >= 0.000001 && Number(s) <= 100000
const validSwap = (s: string) => /^-?(?:0|[1-9]\d?)(?:\.\d{1,10})?$/.test(s)
export function parseMap(text: string, now = Date.now()): Snapshot {
  const lines = rows(text, spotHeader, currencies.length)
  const [asOf, reference] = lines[0]
  if (!timestamp(asOf) || !timestamp(reference) || reference >= asOf || Date.parse(asOf) > now)
    throw Error('Set a past UTC snapshot with an earlier UTC reference.')
  const current = {} as Prices,
    previous = {} as Prices
  for (const [i, [time, ref, code, today, before]] of lines.entries()) {
    if (time !== asOf || ref !== reference)
      throw Error('Use the same two timestamps for every currency.')
    if (!Object.hasOwn(cities, code) || Object.hasOwn(current, code))
      throw Error('Check the currency or duplicate on line ' + (i + 2) + '.')
    if (
      !price(today) ||
      !price(before) ||
      (code === 'USD' && (Number(today) !== 1 || Number(before) !== 1))
    )
      throw Error('Check USD prices on line ' + (i + 2) + '. Use 1 for both USD values.')
    current[code as Currency] = Number(today)
    previous[code as Currency] = Number(before)
  }
  if (lines.length !== currencies.length) throw Error('Include all eight currencies exactly once.')
  return { asOf, reference, current, previous }
}

export function parseRates(text: string): Swap[] {
  const seen = new Set<string>()
  return rows(text, ratesHeader, 5000).map(([date, pair, close, long, short], i) => {
    if (
      !timestamp(date + 'T00:00:00Z') ||
      !pairs.includes(pair) ||
      !price(close) ||
      !validSwap(long) ||
      !validSwap(short)
    )
      throw Error('Check the date, standard pair, close and signed amounts on line ' + (i + 2) + '.')
    const id = date + pair
    if (seen.has(id)) throw Error('Duplicate date and pair on line ' + (i + 2) + '.')
    seen.add(id)
    return { date, pair, close: Number(close), long, short }
  })
}
export function units(raw: string) {
  return /^[1-9]\d{0,7}$/.test(raw) && Number(raw) <= 10_000_000 ? Number(raw) : null
}

// Keep signed USD cash values precise through multiplication and export.
// No implicit 100,000-unit lot, percentage conversion or day-count multiplier.
export function cash(amount: string, size: number) {
  if (!validSwap(amount) || !Number.isSafeInteger(size) || size < 1 || size > 10_000_000)
    throw Error('Check the amount and base units.')
  const [whole, decimal = ''] = amount.replace('-', '').split('.')
  const v = (BigInt(whole) * 10000000000n + BigInt(decimal.padEnd(10, '0'))) * BigInt(size)
  const tail = (v % 10000000000n).toString().padStart(10, '0').replace(/0+$/, '').padEnd(2, '0')
  return (amount.startsWith('-') && v !== 0n ? '-' : '') + (v / 10000000000n).toString() + '.' + tail
}

export const demoRates: Swap[] = ['2026-12-17', '2026-12-16', '2026-12-15'].flatMap((date, day) =>
  pairs.map((pair, i) => {
    const point = conventionalRate(example, pair)
    return {
      date,
      pair,
      close: Number((point.previous * (1 + day * ((i % 3) - 1) * 0.0008)).toFixed(8)),
      long: (((i % 7) - 4 + day) * 0.0000075).toFixed(8),
      short: ((2 - (i % 7) - day) * 0.0000075).toFixed(8),
    }
  }),
)
const csv = (header: string, values: (string | number)[][]) =>
  [header, ...values.map((row) => row.join(','))].join('\r\n') + '\r\n'
export const spotTemplate = csv(
  spotHeader,
  currencies.map((k) => [example.asOf, example.reference, k, example.current[k], example.previous[k]]),
)
export const ratesTemplate = csv(
  ratesHeader,
  demoRates.map((r) => [r.date, r.pair, r.close, r.long, r.short]),
)
export function exportRates(rates: Swap[], size: number, origin: 'Simulation' | 'File') {
  return csv(
    ratesHeader + ',baseUnits,longUSD,shortUSD,source',
    rates.map((r) => [
      r.date,
      r.pair,
      r.close,
      r.long,
      r.short,
      size,
      cash(r.long, size),
      cash(r.short, size),
      origin,
    ]),
  )
}
