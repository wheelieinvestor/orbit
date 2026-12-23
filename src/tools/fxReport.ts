import type { Fill, Sim, Tape } from './replay.ts'
import { replayNumber } from './replayPrices.ts'

export const eurUsd = 'EUR/USD · per euro'
export const utcDay = (time: number) => new Date(time).toISOString().slice(0, 10)
export const reportTypes = ['Fill detail', 'Daily P/L'] as const
export type ReportType = (typeof reportTypes)[number]

export function fxAmount(n: number, usd: boolean) {
  const digits = replayNumber(Math.abs(n))
  const text = digits.includes('e')
    ? digits
    : digits.includes('.')
      ? digits.padEnd(digits.indexOf('.') + 3, '0')
      : digits + '.00'
  return (n < 0 ? '−' : '') + (usd ? '$' : '') + text
}

function validDay(value: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return false
  const stamp = Date.parse(value + 'T00:00:00Z')
  return Number.isFinite(stamp) && utcDay(stamp) === value
}

interface Daily {
  day: string
  count: number
  bought: number
  sold: number
  closed: number
  position: number
  realized: number
  running: number
}

// A close can realize a position opened before the chosen dates. Use the
// engine's actual per-fill P/L and position, keeping even same-frame reversals
// in execution order. No marks, pending orders, file prints or book estimates.
export function fxReport(tape: Tape, sim: Sim, start: string, end: string) {
  const asOf = tape.ticks[sim.cursor].time
  const error =
    !validDay(start) || !validDay(end)
      ? 'Choose both UTC dates.'
      : start > end
        ? 'Start date must be on or before end date.'
        : end > utcDay(asOf)
          ? 'Choose dates through the current replay day.'
          : null
  const observed = sim.fills.filter((f) => f.time <= asOf).reverse()
  const omitted = (observed[0]?.number ?? 1) - 1
  const fills: Fill[] = []
  const days: Daily[] = []
  let bought = 0,
    sold = 0,
    realized = 0,
    closed = 0
  if (!error)
    for (const f of observed) {
      const day = utcDay(f.time)
      if (day < start || day > end) continue
      fills.push(f)
      const buy = Math.max(0, f.qty),
        sell = Math.max(0, -f.qty)
      bought += buy
      sold += sell
      closed += f.closedUnits
      realized += f.realized
      let bucket = days.at(-1)
      if (!bucket || bucket.day !== day) {
        bucket = { day, count: 0, bought: 0, sold: 0, closed: 0, position: 0, realized: 0, running: 0 }
        days.push(bucket)
      }
      bucket.count++
      bucket.bought += buy
      bucket.sold += sell
      bucket.closed += f.closedUnits
      bucket.position = f.positionAfter
      bucket.realized += f.realized
      bucket.running = realized
    }
  return {
    error,
    start,
    end,
    asOf,
    omitted,
    fills,
    days,
    bought,
    sold,
    realized,
    closed,
    source: tape.label === eurUsd ? 'Synthetic' : 'Imported',
    instrument: tape.label,
    multiplier: tape.multiplier,
    unit: tape.label === eurUsd ? 'USD' : 'Tape units',
  }
}

type Cell = string | number

function csvCell(value: Cell) {
  if (typeof value === 'number') return replayNumber(value)
  const plain = value.replace(/[\r\n\t]/g, ' ')
  const safe = /^\s*[=+@-]/.test(plain) ? "'" + plain : plain
  return /[",]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe
}

export function fxCsv(report: ReturnType<typeof fxReport>, type: ReportType) {
  if (report.error || !report.fills.length) return ''
  const columns = [
    'simulation',
    'source',
    'instrument',
    'pnl_unit',
    'multiplier',
    'from_utc',
    'through_utc',
    'as_of_utc',
    'older_fills_omitted',
  ]
  const common = [
    'Local replay',
    report.source,
    report.instrument,
    report.unit,
    report.multiplier,
    report.start,
    report.end,
    new Date(report.asOf).toISOString(),
    report.omitted,
  ]
  const rows: Cell[][] = []
  if (type === 'Fill detail') {
    rows.push([
      ...columns,
      'fill_number',
      'time_utc',
      'side',
      'units',
      'price',
      'reason',
      'closed_units',
      'position_after',
      'realized_pnl',
    ])
    for (const f of report.fills)
      rows.push([
        ...common,
        f.number,
        new Date(f.time).toISOString(),
        f.qty > 0 ? 'Buy' : 'Sell',
        Math.abs(f.qty),
        f.price,
        f.reason,
        f.closedUnits,
        f.positionAfter,
        f.realized,
      ])
  } else {
    rows.push([
      ...columns,
      'date_utc',
      'fills',
      'bought_units',
      'sold_units',
      'closed_units',
      'ending_position',
      'realized_pnl',
      'range_running_pnl',
    ])
    for (const d of report.days)
      rows.push([
        ...common,
        d.day,
        d.count,
        d.bought,
        d.sold,
        d.closed,
        d.position,
        d.realized,
        d.running,
      ])
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
