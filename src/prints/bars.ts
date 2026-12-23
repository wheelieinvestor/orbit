import type { Print, StreamEvent } from '../../shared/stream.ts'
import { tradingDay } from '../../shared/sessions.ts'
import { Amount } from './amount.ts'
import { Renko } from './renko.ts'
import { atrStep, tickStep, type PriceKind, type PriceStep } from './priceStep.ts'

export const printKinds = ['ticks', 'volume', 'range', 'renko'] as const
export type PrintKind = (typeof printKinds)[number]
export interface Aggregation {
  kind: PrintKind
  target: number
}
export const defaults: Record<PrintKind, number> = { ticks: 20, volume: 2000, range: 0.1, renko: 0.1 }
export const printLimit = 100000
export const barLimit = 2000
export const supported = (kind: PrintKind, n: number) =>
  Number.isFinite(n) &&
  n > 0 &&
  (kind === 'ticks'
    ? Number.isInteger(n) && n <= printLimit
    : kind === 'volume'
      ? Number.isInteger(n) && n <= 1_000_000_000
      : (kind === 'range' || kind === 'renko') &&
        n <= 1_000_000 &&
        /^\d+(?:\.\d{1,6})?$/.test(String(n)))

export interface PrintBar {
  id: number
  first: number
  last: number
  open: number
  high: number
  low: number
  close: number
  volume: number
  trades: number
  turnover: number
  cumulativeVWAP: number
  complete: boolean
}
export interface PrintWindow {
  day: string
  bars: PrintBar[]
  settings: Aggregation
  step?: PriceStep
  received: number
  retained: number
  used: number
  volume: number
  duplicates: number
  ignored: number
  late: number
  denied: boolean
  overflow: boolean
  epoch: number
}

export function validPrint(p: Print) {
  return (
    p.type === 'print' &&
    Number.isInteger(p.time) &&
    p.time >= 946684800000 &&
    p.time < 4102444800000 &&
    Number.isFinite(p.price) &&
    p.price > 0 &&
    p.price <= Number.MAX_SAFE_INTEGER &&
    Number.isFinite(p.size) &&
    p.size > 0 &&
    p.size <= Number.MAX_SAFE_INTEGER &&
    typeof p.exchange === 'string' &&
    /^[A-Z0-9]{1,10}$/.test(p.exchange) &&
    typeof p.sequence === 'string' &&
    /^\d{1,22}$/.test(p.sequence)
  )
}

// At the boundary, compare the decimal tape prices without adding a tolerance
// that can span an entire price increment on high-priced instruments.
function priceUnits(value: number) {
  const [whole, fraction = ''] = (value < 1e-6 ? value.toFixed(8) : String(value)).split('.')
  return BigInt(whole + fraction.slice(0, 8).padEnd(8, '0'))
}

function closes(bar: PrintBar, { kind, target }: Aggregation) {
  if (kind === 'ticks') return bar.trades >= target
  if (kind === 'volume') return bar.volume >= target
  const delta = bar.high - bar.low
  if (!delta || Math.abs(delta - target) > Number.EPSILON * bar.high) return delta >= target
  return priceUnits(bar.high) - priceUnits(bar.low) >= priceUnits(target)
}

// Bars follow the exact arrival order used by the tape, including ties in
// exchange time. A single execution never becomes two trades or virtual fills.
class Builder {
  bars: PrintBar[] = []
  private count = 0
  private totalValue = new Amount()
  private totalSize = new Amount()
  private value = new Amount()
  private size = new Amount()
  used = 0
  overflow = false
  get volume() {
    return this.totalSize.value
  }
  private renko?: Renko
  constructor(readonly settings: Aggregation) {
    if (settings.kind === 'renko') this.renko = new Renko(settings.target, barLimit)
  }
  push(p: Print) {
    if (this.overflow) return
    const move = this.renko?.project(p.price)
    if (
      (this.renko && !move) ||
      p.size > Number.MAX_SAFE_INTEGER - this.totalSize.value ||
      !(p.price * p.size > 0)
    ) {
      this.overflow = true
      return
    }
    this.used++
    const cumulativeVWAP = this.totalValue.add(p.price * p.size) / this.totalSize.add(p.size)
    if (this.renko && move) return this.renko.push(p, move, cumulativeVWAP)
    const old = this.bars.at(-1)
    if (!old || old.complete) {
      this.value = new Amount()
      this.size = new Amount()
      this.bars.push({
        id: ++this.count,
        first: p.time,
        last: p.time,
        open: p.price,
        high: p.price,
        low: p.price,
        close: p.price,
        volume: 0,
        trades: 0,
        turnover: 0,
        cumulativeVWAP,
        complete: false,
      })
      if (this.bars.length > barLimit) this.bars.shift()
    }
    const bar = this.bars.at(-1)!
    bar.high = Math.max(bar.high, p.price)
    bar.low = Math.min(bar.low, p.price)
    bar.close = p.price
    bar.volume = this.size.add(p.size)
    bar.turnover = this.value.add(p.price * p.size)
    bar.cumulativeVWAP = cumulativeVWAP
    bar.trades++
    bar.last = p.time
    bar.complete = closes(bar, this.settings)
  }
  snapshot() {
    if (this.renko) return this.renko.snapshot()
    // Only the final open bar can change between snapshots.
    const bars = this.bars.slice()
    if (bars.length && !bars.at(-1)!.complete) bars[bars.length - 1] = { ...bars.at(-1)! }
    return bars
  }
}

/** One capture per connected symbol, populated before the 250-row table trim.
 * Active bars advance incrementally. Changing aggregation regroups the exact
 * retained prints. No packet times, price interpolation or volume deltas.
 */
export class PrintCapture {
  private rows: Print[] = []
  private seen = new Set<string>()
  private head = 0
  private builder: Builder
  private fixed = { ...defaults }
  private steps: Partial<Record<PriceKind, PriceStep>> = {}
  private day = ''
  private bucket = -1
  private bucketDay = ''
  private latest = 0
  private watermark = 0
  private received = 0
  private duplicates = 0
  private ignored = 0
  private late = 0
  private denied = false
  private epoch = 0
  private snapshot: PrintWindow
  private listeners = new Set<() => void>()
  constructor(
    private symbol: string,
    settings: Aggregation = { kind: 'ticks', target: defaults.ticks },
  ) {
    if (!supported(settings.kind, settings.target)) throw Error('Invalid trade aggregation')
    this.fixed[settings.kind] = settings.target
    this.builder = new Builder({ ...settings })
    this.snapshot = this.read()
  }
  get = () => this.snapshot
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private read(): PrintWindow {
    const b = this.builder
    return {
      day: this.day,
      bars: b.snapshot(),
      settings: b.settings,
      step: this.stepFor(b.settings.kind),
      received: this.received,
      retained: this.rows.length,
      used: b.used,
      volume: b.volume,
      duplicates: this.duplicates,
      ignored: this.ignored,
      late: this.late,
      denied: this.denied,
      overflow: b.overflow,
      epoch: this.epoch,
    }
  }
  private publish() {
    this.snapshot = this.read()
    for (const listener of this.listeners) listener()
  }
  private stepFor(kind: PrintKind) {
    return kind === 'range' || kind === 'renko' ? this.steps[kind] : undefined
  }
  private settingsFor(kind: PrintKind) {
    return { kind, target: this.stepFor(kind)?.target ?? this.fixed[kind] }
  }
  private reset(nextDay = '') {
    this.epoch++
    this.rows = []
    this.seen.clear()
    this.head = 0
    // A prior-session step expires with its capture date. Never silently
    // carry an old volatility estimate onto another session or connection.
    for (const kind of ['range', 'renko'] as const) {
      const step = this.steps[kind]
      if (step?.method === 'atr' && step.reference.day !== nextDay) delete this.steps[kind]
    }
    this.builder = new Builder(this.settingsFor(this.builder.settings.kind))
    this.day = nextDay
    this.denied = false
    this.latest = this.watermark = this.received = this.duplicates = this.ignored = this.late = 0
  }
  clear() {
    this.reset()
    this.publish()
  }
  rewind() {
    // A replay file contains exactly one Eastern date. Its reference bars
    // predate every playhead position, even when rewinding to print zero.
    this.reset(this.day)
    this.publish()
  }
  configure({ kind, target }: Aggregation) {
    if (!supported(kind, target)) throw Error('Invalid trade aggregation')
    const hadStep = !!this.stepFor(kind)
    if (kind === 'range' || kind === 'renko') delete this.steps[kind]
    this.fixed[kind] = target
    this.select(kind, hadStep)
  }
  applyStep(kind: PriceKind, step: PriceStep) {
    if (
      (kind !== 'range' && kind !== 'renko') ||
      kind !== this.builder.settings.kind ||
      !step ||
      (step.method !== 'ticks' && step.method !== 'atr') ||
      (step.method === 'atr' &&
        (!this.day ||
          this.denied ||
          step.reference?.symbol !== this.symbol ||
          step.reference.day !== this.day))
    )
      return false
    const next =
      step.method === 'ticks'
        ? tickStep(String(step.count), String(step.size))
        : atrStep(step.reference, String(step.factor))
    if (typeof next === 'string' || next.target !== step.target || !supported(kind, step.target))
      return false
    this.steps[kind] = next
    this.select(kind, true)
    return true
  }
  select(kind: PrintKind, basisChanged = false) {
    const { target } = this.settingsFor(kind)
    if (!supported(kind, target)) throw Error('Invalid trade aggregation')
    if (this.builder.settings.kind === kind && this.builder.settings.target === target) {
      if (basisChanged) this.publish()
      return
    }
    this.builder = new Builder({ kind, target })
    this.epoch++
    for (let i = 0; i < this.rows.length; i++)
      this.builder.push(this.rows[(this.head + i) % this.rows.length])
    this.publish()
  }
  receive(events: readonly StreamEvent[]) {
    let changed = false
    for (const p of events) {
      if (!p || typeof p !== 'object' || !('symbol' in p) || p.symbol !== this.symbol) continue
      if (p.type === 'issue' && (p.feed === 'all' || p.feed === 'prints')) {
        this.reset()
        this.denied = true
        changed = true
        continue
      }
      if (p.type !== 'print') continue
      changed = true
      if (!validPrint(p)) {
        this.ignored++
        continue
      }
      const minute = Math.floor(p.time / 60000)
      if (this.bucket !== minute) {
        this.bucket = minute
        this.bucketDay = tradingDay(p.time / 1000)
      }
      if (this.bucketDay < this.day || p.time <= this.watermark) {
        this.ignored++
        continue
      }
      if (this.bucketDay !== this.day) {
        this.reset(this.bucketDay)
      }
      if (this.seen.has(p.sequence)) {
        this.duplicates++
        continue
      }
      this.denied = false
      if (p.time < this.latest) this.late++
      this.latest = Math.max(p.time, this.latest)
      this.received++
      this.seen.add(p.sequence)
      if (this.rows.length === printLimit) {
        const oldest = this.rows[this.head]
        this.watermark = Math.max(this.watermark, oldest.time)
        this.seen.delete(oldest.sequence)
        this.rows[this.head] = p
        this.head = (this.head + 1) % printLimit
      } else this.rows.push(p)
      this.builder.push(p)
    }
    if (changed) this.publish()
  }
}
