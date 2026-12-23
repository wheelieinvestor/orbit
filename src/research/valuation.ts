import type { CompanyResponse } from '../../shared/company.ts'
import type { Quote } from '../../shared/model.ts'
import { validDay } from './model.ts'
import { tradingDay } from '../../shared/sessions.ts'

type Reference = Pick<Quote, 'symbol' | 'last' | 'lastTime' | 'closeDate'>
export type Segment = { name: string; weight: string; growth: string; margin: string }
export type Drivers = { years: number; multiple: string; dilution: string; segments: Segment[] }
export type Projection = {
  year: number
  revenue: number
  net: number
  eps: number
  value: number | null
  contributions: number[]
  values: number[] | null
}
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const positive = (n: unknown): n is number => finite(n) && n > 0
function entry(field: string) {
  return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(field.trim()) ? Number(field) : NaN
}

function reference(data: CompanyResponse, quote?: Reference) {
  if (data.profile.data?.currency !== 'USD' || quote?.symbol !== data.symbol || !positive(quote.last))
    return
  if (quote.closeDate) {
    if (validDay(quote.closeDate) && quote.closeDate <= data.today)
      return { last: quote.last, day: quote.closeDate, at: null }
    return
  }
  if (
    !positive(quote.lastTime) ||
    quote.lastTime >= 4102444800 ||
    tradingDay(quote.lastTime) > data.today
  )
    return
  return { last: quote.last, day: tradingDay(quote.lastTime), at: quote.lastTime }
}

export function basis(data: CompanyResponse, quote?: Reference) {
  const latest = data.income.data
    ?.filter(
      (p) =>
        p.quarter === null &&
        validDay(p.filed) &&
        validDay(p.period) &&
        p.period <= p.filed &&
        p.filed <= data.today,
    )
    .sort((a, b) => b.period.localeCompare(a.period) || b.filed.localeCompare(a.filed))[0]
  if (!latest || !positive(latest.revenue) || !finite(latest.net) || !positive(latest.dilutedShares))
    return
  const margin = (latest.net / latest.revenue) * 100
  const eps = latest.net / latest.dilutedShares
  if (!finite(margin) || !finite(eps)) return
  const price = reference(data, quote)
  const observed = price && eps > 0 ? price.last / eps : null
  const multiple = positive(observed) && observed <= 10000 ? String(+observed.toFixed(4) || '') : ''
  return {
    year: latest.year,
    period: latest.period,
    filed: latest.filed,
    revenue: latest.revenue,
    net: latest.net,
    shares: latest.dilutedShares,
    margin,
    eps,
    currency: data.profile.data?.currency,
    price,
    multiple,
  }
}

export type Basis = NonNullable<ReturnType<typeof basis>>
export function initialDrivers(base: Basis): Drivers {
  return {
    years: 3,
    multiple: base.multiple,
    dilution: '0',
    segments: [{ name: 'Company', weight: '100', growth: '0', margin: String(+base.margin.toFixed(5)) }],
  }
}

export function splitSegment(segments: Segment[]) {
  if (!segments.length || segments.length >= 4) return segments
  const last = segments[segments.length - 1]
  const w = entry(last.weight)
  if (!positive(w) || w > 100) return segments
  const half = +(w / 2).toFixed(6)
  if (half <= 0 || half >= w) return segments
  return [
    ...segments.slice(0, -1),
    {
      ...last,
      weight: String(+(w - half).toFixed(6)),
      name: segments.length === 1 && last.name === 'Company' ? 'Segment 1' : last.name,
    },
    { ...last, name: 'Segment ' + (segments.length + 1), weight: String(half) },
  ]
}

export function combineLast(segments: Segment[]) {
  if (segments.length < 2) return segments
  const previous = segments[segments.length - 2]
  const total = entry(previous.weight) + entry(segments[segments.length - 1].weight)
  return [
    ...segments.slice(0, -2),
    {
      ...previous,
      weight: segments.length === 2 ? '100' : finite(total) ? String(+total.toFixed(6)) : '',
    },
  ]
}

type Scenario = { error: string; points: Projection[] }
export function forecast(base: Basis, inputs: Drivers): Scenario {
  const invalid = (error: string) => ({ error, points: [] })
  const growth = entry(inputs.dilution)
  const multiple = entry(inputs.multiple)
  if (!Number.isInteger(inputs.years) || inputs.years < 1 || inputs.years > 7)
    return invalid('Choose one to seven years.')
  if (!finite(growth) || growth < -90 || growth > 500)
    return invalid('Annual share change must be between −90% and 500%.')
  if (inputs.multiple && (!positive(multiple) || multiple > 10000))
    return invalid('Enter a positive P/E up to 10,000 or leave it blank.')
  const segments = inputs.segments.map((s) => ({
    weight: entry(s.weight),
    growth: entry(s.growth),
    margin: s.margin === String(+base.margin.toFixed(5)) ? base.margin : entry(s.margin),
  }))
  if (
    !segments.length ||
    segments.length > 4 ||
    segments.some((s) => !positive(s.weight) || s.weight > 100) ||
    Math.abs(segments.reduce((v, s) => v + s.weight, 0) - 100) > 1e-7
  )
    return invalid('Enter positive revenue weights that add up to 100%.')
  if (segments.some((s) => !finite(s.growth) || s.growth < -100 || s.growth > 500))
    return invalid('Annual revenue growth must be between −100% and 500%.')
  if (segments.some((s) => !finite(s.margin)))
    return invalid('Enter a net margin for every segment. Losses can be negative.')
  const points: Projection[] = []
  for (let t = 1; t <= inputs.years; t++) {
    const contributions = segments.map(
      (s) => base.revenue * (s.weight / 100) * (1 + s.growth / 100) ** t,
    )
    const revenue = contributions.reduce((total, r) => total + r, 0)
    const earnings = contributions.map((r, i) => r * (segments[i].margin / 100))
    const net = earnings.reduce((total, amount) => total + amount, 0)
    const shares = base.shares * (1 + growth / 100) ** t
    const eps = net / shares
    const value = eps > 0 && positive(multiple) ? eps * multiple : null
    const values = value === null ? null : earnings.map((amount) => (amount / shares) * multiple)
    if (!positive(shares) || ![revenue, net, eps, value ?? 0, ...(values ?? [])].every(finite))
      return invalid('Reduce the inputs to keep the model in range.')
    points.push({ year: base.year + t, revenue, net, eps, value, contributions, values })
  }
  return { error: '', points }
}
