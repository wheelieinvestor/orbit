// Local matching only. This module has no broker, transport, or account dependency.
export type Level = [price: number, size: number]
export interface Tick {
  time: number
  bids: Level[]
  asks: Level[]
  trade: Level | null
  venue: string
}
export interface Tape {
  label: string
  multiplier: number
  step: number
  ticks: Tick[]
}
export const prices = (tick: Tick) => ({ bid: tick.bids[0][0], ask: tick.asks[0][0] })
const positive = (x: unknown): x is number =>
  typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= 1e8
const aligned = (x: number, step: number) => Math.abs(x / step - Math.round(x / step)) < 0.000001

export function parseTape(input: string): Tape {
  if (input.length > 4_000_000) throw Error('Choose a file up to 4 MB.')
  const tape: Tape = JSON.parse(input)
  if (
    !tape ||
    typeof tape.label !== 'string' ||
    !/^[A-Za-z0-9 ./_-]{1,36}$/.test(tape.label) ||
    !positive(tape.multiplier) ||
    tape.multiplier > 100000 ||
    !positive(tape.step) ||
    tape.step < 0.00001 ||
    !Array.isArray(tape.ticks) ||
    tape.ticks.length < 2 ||
    tape.ticks.length > 10000
  )
    throw Error('Check the instrument, multiplier, tick size and frame count.')
  const level = (x: Level) =>
    Array.isArray(x) &&
    x.length === 2 &&
    positive(x[0]) &&
    positive(x[1]) &&
    Number.isInteger(x[1]) &&
    aligned(x[0], tape.step)
  const side = (rows: Level[], sign: number) =>
    Array.isArray(rows) &&
    rows.length > 0 &&
    rows.length <= 50 &&
    rows.every((r, i) => level(r) && (i === 0 || sign * (r[0] - rows[i - 1][0]) > 0))
  let stamp = 0
  for (const [i, r] of tape.ticks.entries()) {
    if (
      !r ||
      !Number.isSafeInteger(r.time) ||
      r.time <= stamp ||
      r.time > 4102444800000 ||
      !side(r.bids, -1) ||
      !side(r.asks, 1) ||
      r.bids[0][0] > r.asks[0][0] ||
      !(r.trade === null || level(r.trade)) ||
      typeof r.venue !== 'string' ||
      !/^[a-zA-Z0-9 ._-]{1,16}$/.test(r.venue)
    )
      throw Error('Invalid or unordered depth snapshot at row ' + (i + 1) + '.')
    stamp = r.time
  }
  return tape
}
export function sampleTape(
  label: string,
  price: number,
  step: number,
  multiplier: number,
  time: number,
): Tape {
  let seed = 1237
  const draw = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }
  let mid = Math.max(14, Math.round(price / step))
  const fmt = (n: number) => Number((n * step).toFixed(5))
  const ticks = Array.from({ length: 480 }, (_, k): Tick => {
    mid = Math.max(14, mid + Math.round(4 * (draw() - 0.5) + Math.sin(k / 20) * 0.55))
    const spread = 1 + Math.floor(draw() * 2)
    const rows = (side: number) =>
      Array.from({ length: 12 }, (_, i): Level => [
        fmt(mid + (side > 0 ? spread : 0) + side * i),
        1 + Math.floor(draw() ** 2 * 800),
      ])
    return {
      time: time + k * 1000,
      bids: rows(-1),
      asks: rows(1),
      trade: [fmt(mid + (draw() > 0.5 ? spread : 0)), 1 + Math.floor(draw() ** 3 * 180)],
      venue: 'SIM',
    }
  })
  return { label, multiplier, step, ticks }
}

export type Kind = 'Market' | 'Limit' | 'Stop' | 'Stop limit' | 'Trailing'
export interface Instruction {
  side: 1 | -1
  qty: number
  kind: Kind
  limit: number
  stop: number
  trail: number
  targetTicks: number
  riskTicks: number
}
interface Pending extends Instruction {
  triggered: boolean
  anchor: number
}
export const replayFillLimit = 500
export interface Fill {
  number: number
  time: number
  price: number
  qty: number
  closedUnits: number
  positionAfter: number
  reason: string
  realized: number
}
export interface Sim {
  cursor: number
  qty: number
  basis: number
  realized: number
  pending: Pending | null
  bracket: { stop: number; target: number } | null
  fills: Fill[]
  message: string
}
export const fresh = (): Sim => ({
  cursor: 0,
  qty: 0,
  basis: 0,
  realized: 0,
  pending: null,
  bracket: null,
  fills: [],
  message: '',
})
export function validate(s: Sim, t: Tape, d: Instruction) {
  const px = (n: number) => positive(n) && aligned(n, t.step)
  if (s.pending || s.bracket) return 'Cancel the working order before staging another.'
  if (
    ![1, -1].includes(d.side) ||
    !['Market', 'Limit', 'Stop', 'Stop limit', 'Trailing'].includes(d.kind)
  )
    return 'Invalid order.'
  if (
    !Number.isInteger(d.qty) ||
    d.qty <= 0 ||
    d.qty > 100000 ||
    Math.abs(s.qty + d.qty * d.side) > 100000
  )
    return 'Use 1 to 100,000 units and stay within the position limit.'
  if ((d.kind === 'Limit' || d.kind === 'Stop limit') && !px(d.limit))
    return 'Enter a positive limit aligned to the tick size.'
  if ((d.kind === 'Stop' || d.kind === 'Stop limit') && !px(d.stop))
    return 'Enter a positive stop aligned to the tick size.'
  if (d.kind === 'Trailing' && !px(d.trail))
    return 'Enter a positive trailing distance aligned to the tick size.'
  if (d.targetTicks !== 0 || d.riskTicks !== 0) {
    if (s.qty !== 0) return 'Attach exits only when opening from flat.'
    if (![d.targetTicks, d.riskTicks].every((n) => Number.isInteger(n) && n >= 1 && n <= 100000))
      return 'Enter both exit distances in whole ticks.'
  }
  return null
}
function fill(s: Sim, t: Tape, qty: number, price: number, reason: string, d?: Instruction): Sim {
  const after = s.qty + qty
  const same = s.qty * qty >= 0
  const closedUnits = same ? 0 : Math.min(Math.abs(qty), Math.abs(s.qty))
  const realized = same ? 0 : Math.sign(s.qty) * closedUnits * (price - s.basis) * t.multiplier
  const basis = !after
    ? 0
    : same
      ? (s.qty * s.basis + qty * price) / after
      : Math.sign(after) === Math.sign(qty)
        ? price
        : s.basis
  const bracket = d?.targetTicks
    ? { target: price + d.side * d.targetTicks * t.step, stop: price - d.side * d.riskTicks * t.step }
    : null
  if (bracket && Math.min(bracket.stop, bracket.target) <= 0)
    return { ...s, pending: null, message: 'Order rejected. Exit prices must be positive.' }
  const entry = {
    number: (s.fills[0]?.number ?? 0) + 1,
    time: t.ticks[s.cursor].time,
    price,
    qty,
    closedUnits,
    positionAfter: after,
    reason,
    realized,
  }
  return {
    ...s,
    qty: after,
    basis,
    realized: s.realized + realized,
    pending: null,
    bracket,
    fills: [entry, ...s.fills].slice(0, replayFillLimit),
    message: reason + ' filled at ' + Number(price.toFixed(5)),
  }
}
function match(s: Sim, t: Tape): Sim {
  const { bid, ask } = prices(t.ticks[s.cursor])
  if (s.bracket) {
    const px = s.qty > 0 ? bid : ask
    const side = Math.sign(s.qty)
    if (side * (px - s.bracket.stop) <= 1e-9) return fill(s, t, -s.qty, px, 'Protective stop')
    if (side * (px - s.bracket.target) >= -1e-9) return fill(s, t, -s.qty, px, 'Profit target')
  }
  if (!s.pending) return s
  const d = { ...s.pending }
  const px = d.side > 0 ? ask : bid
  if (d.kind === 'Trailing') {
    d.anchor = d.side > 0 ? Math.min(d.anchor, ask) : Math.max(d.anchor, bid)
    d.stop = d.anchor + d.side * d.trail
  }
  if (d.kind === 'Stop' || d.kind === 'Stop limit' || d.kind === 'Trailing') {
    d.triggered ||= d.side * (px - d.stop) >= -1e-9
    if (!d.triggered) return { ...s, pending: d }
  }
  if ((d.kind === 'Limit' || d.kind === 'Stop limit') && d.side * (px - d.limit) > 1e-9)
    return { ...s, pending: d }
  return fill(s, t, d.side * d.qty, px, d.kind, d)
}
export function stage(s: Sim, t: Tape, d: Instruction) {
  const error = validate(s, t, d)
  if (error) return { ...s, message: error }
  const { bid, ask } = prices(t.ticks[s.cursor])
  if (d.kind === 'Trailing' && d.side < 0 && bid <= d.trail)
    return { ...s, message: 'Trailing stop must start above zero.' }
  return match(
    {
      ...s,
      pending: { ...d, triggered: false, anchor: d.side > 0 ? ask : bid },
      message: d.kind + ' working',
    },
    t,
  )
}
export function advance(s: Sim, t: Tape) {
  if (s.cursor >= t.ticks.length - 1) return s
  return match({ ...s, cursor: s.cursor + 1 }, t)
}
export function flatten(s: Sim, t: Tape) {
  const { bid, ask } = prices(t.ticks[s.cursor])
  return s.qty
    ? fill(s, t, -s.qty, s.qty > 0 ? bid : ask, 'Flatten')
    : { ...s, pending: null, bracket: null, message: 'Flat' }
}
