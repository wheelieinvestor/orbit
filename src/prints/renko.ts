import type { Print } from '../../shared/stream.ts'
import type { PrintBar } from './bars.ts'
import { Amount } from './amount.ts'

// Targets have at most six decimal places. Use the tape's finer price grid so
// a print one unit below a threshold cannot round up and close a brick.
const scale = 100_000_000

// Multiplying an eight-place price near the precision limit can round twice.
// Read decimal digits first so 40000000.00000019 ends in 19, not 20.
const units = (value: number) => Number(value.toFixed(8).replace('.', ''))
export const brickHeight = (bar: PrintBar) => (units(bar.high) - units(bar.low)) / scale

interface Move {
  price: number
  from: number
  step: number
  count: number
  to: number
}

class Prints {
  private size = new Amount()
  private value = new Amount()
  trades = 0
  constructor(readonly first: number) {}
  add(p: Print) {
    this.size.add(p.size)
    this.value.add(p.price * p.size)
    this.trades++
    return this
  }
  get volume() {
    return this.size.value
  }
  get turnover() {
    return this.value.value
  }
}

// A jump crosses any number of levels, but contributes at most one new trade.
// Keep the run compressed until the capture publishes a bounded visible tail.
interface Run {
  start: number
  end: number
  from: number
  step: number
  time: number
  priorVWAP: number
  vwap: number
  first?: Prints
  final?: Prints
}

function brick(
  id: number,
  from: number,
  to: number,
  time: number,
  cumulativeVWAP: number,
  complete: boolean,
  prints?: Prints,
): PrintBar {
  const open = from / scale
  const close = to / scale
  return {
    id,
    open,
    close,
    high: Math.max(open, close),
    low: Math.min(open, close),
    first: prints?.first ?? time,
    last: time,
    trades: prints?.trades ?? 0,
    volume: prints?.volume ?? 0,
    turnover: prints?.turnover ?? 0,
    cumulativeVWAP,
    complete,
  }
}

export class Renko {
  private readonly unit: number
  private low?: number
  private high?: number
  private closed = 0
  private vwap = 0
  private waiting?: Prints
  private partial?: PrintBar
  private runs: Run[] = []
  private done: PrintBar[] = []

  constructor(
    target: number,
    private readonly limit: number,
  ) {
    this.unit = Math.round(target * scale)
  }

  // The first trade anchors the grid. Only movement outside the previous
  // brick counts. Reversing requires one full step past its opposite edge.
  project(value: number): Move | undefined {
    const price = units(value)
    if (
      !(price > 0 && price <= 2 ** 52) ||
      Math.abs(price / scale - value) > Math.min(1e-10, Number.EPSILON * value)
    )
      return
    const from = Math.min(this.high ?? price, Math.max(this.low ?? price, price))
    const delta = price - from
    const step = delta < 0 ? -this.unit : this.unit
    const to = price - (delta % this.unit)
    const count = (to - from) / step
    // Leave room for the partial and safe arithmetic while paging the chart.
    if (!Number.isSafeInteger(count) || count > Number.MAX_SAFE_INTEGER - this.closed - this.limit)
      return
    return { price, from, step, count, to }
  }

  push(p: Print, { price, from, step, count, to }: Move, vwap: number) {
    if (this.high === undefined) this.low = this.high = price
    if (count) {
      const run: Run = {
        start: this.closed + 1,
        end: this.closed + count,
        time: p.time,
        from,
        step,
        priorVWAP: this.vwap,
        vwap,
        first: this.waiting,
      }
      this.closed = run.end
      this.high = Math.max(to, to - step)
      this.low = Math.min(to, to - step)
      this.waiting = undefined
      this.partial = undefined
      // Put the whole triggering trade at the actual execution price. Prior
      // trades stay on the first crossed brick. No size goes to gap levels.
      if (price === to) run.final = ((count === 1 && run.first) || new Prints(p.time)).add(p)
      this.runs.push(run)
      if (this.runs.length >= 2 * this.limit) this.runs.splice(0, this.limit)
    }
    if (!count || price !== to) {
      this.waiting ??= new Prints(p.time)
      this.partial = brick(this.closed + 1, to, price, p.time, vwap, false, this.waiting.add(p))
    }
    this.vwap = vwap
  }

  snapshot() {
    const first = Math.max(1, this.closed + (this.partial ? 1 : 0) - this.limit + 1)
    if (this.runs.length || (this.done[0]?.id ?? first) < first) {
      this.done = this.done.filter((b) => b.id >= first)
      for (const run of this.runs) {
        for (let id = Math.max(first, run.start); id <= run.end; id++) {
          const open = run.from + (id - run.start) * run.step
          const final = id === run.end && run.final
          const prints = final || (id === run.start ? run.first : undefined)
          this.done.push(
            brick(id, open, open + run.step, run.time, final ? run.vwap : run.priorVWAP, true, prints),
          )
        }
      }
      this.runs = []
    }
    return this.partial ? [...this.done, this.partial] : this.done.slice()
  }
}
