import type { Bar } from '../../shared/model.ts'
import type { PatternEvent, Point } from './patterns.ts'
import {
  additionalCandles,
  candleDefaults,
  candleMinimum,
  type CandleSettings,
  type CandleId,
} from './candleLibrary.ts'

export interface CandleMeasurement {
  lookback?: number
  mean?: number
  trend?: number
  slope?: number
  threshold?: number
  movement?: number
  sides?: number
}
// Only compare a fitted trend after the selected prior window is complete.
// Symmetric terms cancel the price level before multiplication.
function closeSlope(bars: Bar[], i: number, n: number) {
  if (i < n) return 0
  let sum = 0
  for (let j = 0; j < Math.floor(n / 2); j++)
    sum += ((n - 1) / 2 - j) * (bars[i - 1 - j].close - bars[i - n + j].close)
  return (sum * 12) / (n * (n * n - 1))
}
function facts(bars: Bar[], cfg: CandleSettings) {
  let rise = 0,
    fall = 0,
    trueRange = 0,
    atr = 0
  return bars.map((bar, i) => {
    const { high, low, open, close } = bar
    const prior = bars[i - 1]
    const body = Math.abs(close - open),
      top = Math.max(open, close),
      bottom = Math.min(open, close)
    const tail = bottom - low,
      head = high - top
    const slope = cfg.trendMethod === 'slope' ? closeSlope(bars, i, cfg.trendCloses) : undefined
    const up = slope === undefined ? rise >= cfg.trendCloses - 1 : slope > 0,
      down = slope === undefined ? fall >= cfg.trendCloses - 1 : slope < 0
    rise = prior && prior.close < close ? rise + 1 : 0
    fall = prior && prior.close > close ? fall + 1 : 0
    // Bounded, strictly preceding mean. Recompute over this small window so
    // an isolated large bar cannot leave stale floating point cancellation.
    let mean = 0
    if (i >= cfg.bodyLookback) {
      for (let j = i - cfg.bodyLookback; j < i; j++) mean += Math.abs(bars[j].open - bars[j].close)
      mean /= cfg.bodyLookback
    }
    const tr = prior ? Math.max(high, prior.close) - Math.min(low, prior.close) : high - low
    if (i < cfg.stepPeriod) trueRange += tr
    atr = i < cfg.stepPeriod ? trueRange / cfg.stepPeriod : atr + (tr - atr) / cfg.stepPeriod
    const tiny = mean * 0.05
    // A subtraction such as 100.10 - 100 can land just below a 0.10
    // boundary. Guard computed widths only. Exact OHLC comparisons stay exact.
    const eps = Number.EPSILON * 4 * Math.max(high, mean)
    const noHead = head === 0 || head + eps < tiny
    const noTail = tail === 0 || tail + eps < tiny
    return {
      i,
      high,
      low,
      open,
      close,
      body,
      top,
      bottom,
      tail,
      head,
      up,
      down,
      atr: i + 1 >= cfg.stepPeriod ? atr : NaN,
      mean,
      eps,
      slope,
      prior: prior?.close,
      long: mean > 0 && body > mean + eps,
      short: body + eps < mean * cfg.shortFactor,
      doji: body + eps < tiny,
      noTail,
      noHead,
      near: mean && cfg.nearPercent ? (mean * cfg.nearPercent) / 100 + eps : 0,
      longTail: tail > mean * cfg.shadowFactor + eps,
      longHead: head > mean * cfg.shadowFactor + eps,
      maru: noTail && noHead,
      green: close > open,
      red: close < open,
      advances: up && close > prior.close,
      declines: down && close < prior.close,
    }
  })
}
type Candle = ReturnType<typeof facts>[number]
function mirror(c: Candle): Candle {
  return {
    ...c,
    open: -c.open,
    close: -c.close,
    high: -c.low,
    low: -c.high,
    top: -c.bottom,
    bottom: -c.top,
    head: c.tail,
    tail: c.head,
    up: c.down,
    down: c.up,
    noHead: c.noTail,
    noTail: c.noHead,
    longHead: c.longTail,
    longTail: c.longHead,
    green: c.red,
    red: c.green,
    advances: c.declines,
    declines: c.advances,
  }
}
const within = (value: number, bar: Candle) => value > bar.bottom && value < bar.top
const enclosed = (outer: Candle, inner: Candle) =>
  within(inner.open, outer) && within(inner.close, outer)
const between = (value: number, low: number, high: number) => value > low && value < high
const mid = (bar: Candle) => (bar.open + bar.close) / 2
type Add = (id: CandleId) => void

// A single set of comparisons serves mirror pairs. In this orientation
// up/green means the direction of the named signal or continuation.
function paired(all: Candle[], i: number, positive: boolean, priorRise: boolean, add: Add) {
  const a = all[i - 4],
    b = all[i - 3],
    c = all[i - 2],
    d = all[i - 1],
    e = all[i]
  if (e.long && e.green && e.maru) add(positive ? 'marubozuUp' : 'marubozuDown')
  if (e.declines && e.doji && e.longHead && e.longTail)
    add(positive ? 'longLeggedDojiUp' : 'longLeggedDojiDown')
  if (!d) return
  // Both descriptions in Schwab's Belt Hold entry specify an uptrend.
  if (priorRise && e.long && e.green && d.low - e.open > e.mean + e.eps)
    add(positive ? 'beltHoldUp' : 'beltHoldDown')
  if (d.red && e.green && d.maru && e.maru && e.low > d.high) add(positive ? 'kickingUp' : 'kickingDown')
  if (d.long && d.red) {
    if (d.declines) {
      if (e.open === e.close && within(e.close, d)) add(positive ? 'haramiCrossUp' : 'haramiCrossDown')
      if (e.green && e.long) {
        if (e.close === d.close) add(positive ? 'meetingLinesUp' : 'meetingLinesDown')
        if (within(e.open, d) && e.close > d.open) add(positive ? 'oneWhiteSoldier' : 'oneBlackCrow')
      }
    }
    if (d.up && e.green && e.long && e.open === d.open && e.noTail)
      add(positive ? 'separatingLinesUp' : 'separatingLinesDown')
  }
  if (!c) return
  if (c.down && c.doji && d.doji && e.doji && d.high < Math.min(c.low, e.low))
    add(positive ? 'triStarUp' : 'triStarDown')
  if (c.declines && c.red && e.green) {
    if (c.long && d.doji && d.high < c.low) {
      if (e.low > d.high) add(positive ? 'abandonedBabyUp' : 'abandonedBabyDown')
      if (e.close > mid(c)) add(positive ? 'morningDojiStar' : 'eveningDojiStar')
    }
    if (d.green && e.close > d.close) {
      if (c.long && d.short && enclosed(c, d)) add(positive ? 'threeInsideUp' : 'threeInsideDown')
      if (d.long && enclosed(d, c)) add(positive ? 'threeOutsideUp' : 'threeOutsideDown')
    }
  }
  if (c.advances && c.green) {
    // White means an actual up bar on either side, independent of the mirror.
    if (
      (positive ? d.green && e.green : d.red && e.red) &&
      d.bottom > c.top &&
      d.open === e.open &&
      Math.abs(d.body - e.body) <= e.near
    )
      add(positive ? 'sideBySideWhiteLinesUp' : 'sideBySideWhiteLinesDown')
    if (d.green && d.low > c.high && e.red) {
      if (c.long && d.long && e.open >= d.low && e.close <= c.high)
        add(positive ? 'upsideGapThreeMethods' : 'downsideGapThreeMethods')
      if (within(e.open, d) && between(e.close, c.high, d.low))
        add(positive ? 'upsideTasukiGap' : 'downsideTasukiGap')
    }
  }
  if (!b) return
  if (
    b.advances &&
    b.long &&
    b.green &&
    c.long &&
    c.green &&
    d.long &&
    d.green &&
    c.close > b.close &&
    d.close > c.close &&
    within(c.open, b) &&
    within(d.open, c) &&
    e.red &&
    e.open > Math.max(b.high, c.high, d.high) &&
    e.close < b.open
  )
    add(positive ? 'threeLineStrikeUp' : 'threeLineStrikeDown')
  if (!a) return
  if (
    a.declines &&
    a.long &&
    a.red &&
    b.red &&
    b.high < a.low &&
    c.close < b.close &&
    d.close < c.close &&
    d.red &&
    e.long &&
    e.green &&
    between(e.close, b.high, a.low)
  )
    add(positive ? 'breakawayUp' : 'breakawayDown')
  if (a.advances && a.long && a.green && b.short && c.short && d.short && e.long && e.green) {
    if (
      within(b.close, a) &&
      within(c.close, a) &&
      within(d.close, a) &&
      c.close < b.close &&
      d.close < c.close &&
      e.close > a.close
    )
      add(positive ? 'risingThreeMethods' : 'fallingThreeMethods')
    if (
      a.maru &&
      [b, c, d].every(
        (bar) => Math.max(Math.abs(bar.open - a.high), Math.abs(bar.close - a.high)) <= bar.near,
      ) &&
      e.low > Math.max(a.high, b.high, c.high, d.high)
    )
      add(positive ? 'highPriceGappingPlay' : 'lowPriceGappingPlay')
  }
}

function single(all: Candle[], i: number, cfg: CandleSettings, add: Add) {
  const a = all[i - 4],
    b = all[i - 3],
    c = all[i - 2],
    d = all[i - 1],
    e = all[i]
  if (
    e.up &&
    e.short &&
    e.body > 0 &&
    e.bottom >= (e.high + e.low) / 2 &&
    e.noHead &&
    e.tail > cfg.shadowFactor * e.body + e.eps
  )
    add('hangingMan')
  if (!d) return
  if (d.declines && d.red) {
    if (
      e.short &&
      e.body > 0 &&
      e.top <= (e.high + e.low) / 2 &&
      e.noTail &&
      e.head > cfg.shadowFactor * e.body + e.eps
    )
      add('invertedHammer')
    if (e.green && e.open < d.low) {
      if (between(e.close, d.close, mid(d))) add('thrusting')
      if (d.long && e.close === d.low) add('onNeck')
      if (d.long && e.close >= d.close && e.close - d.close <= e.near) add('inNeck')
    }
    if (d.long && e.red) {
      if (e.close === d.close) add('matchingLow')
      if (e.short && enclosed(d, e)) add('homingPigeon')
    }
  }
  if (!c) return
  if (
    c.advances &&
    c.green &&
    b &&
    within(c.open, b) &&
    d.green &&
    e.green &&
    within(d.open, c) &&
    within(e.open, d) &&
    d.close > c.close &&
    e.close > d.close &&
    d.body + d.eps < c.body &&
    e.body + e.eps < d.body &&
    d.body <= c.body * cfg.advanceFactor + d.eps &&
    e.body <= d.body * cfg.advanceFactor + e.eps &&
    d.longHead &&
    e.longHead
  )
    add('advanceBlock')
  if (
    c.green &&
    c.long &&
    d.green &&
    d.long &&
    d.open > c.open &&
    d.close > c.close &&
    e.open > d.open &&
    e.short &&
    (e.low > d.high || Math.abs(e.close - d.close) <= e.near)
  )
    add('deliberation')
  if (
    c.up &&
    c.red &&
    d.red &&
    e.red &&
    c.long &&
    d.long &&
    e.long &&
    c.open === c.prior &&
    d.open === c.close &&
    e.open === d.close
  )
    add('identicalThreeCrows')
  if (c.advances && c.long && c.green && d.red && d.low > c.high && e.red) {
    if (within(e.open, d) && within(e.close, c)) add('twoCrows')
    if (e.open > d.open && between(e.close, c.top, d.bottom)) add('upsideGapTwoCrows')
  }
  if (c.declines && c.red) {
    if (d.green && d.open > c.close && e.red && e.close === c.close) add('stickSandwich')
    if (c.long && d.red && d.longTail) {
      if (
        c.longTail &&
        c.noHead &&
        d.noHead &&
        d.body < c.body &&
        d.low > c.low &&
        e.short &&
        e.red &&
        e.maru &&
        between(e.close, d.low, d.high)
      )
        add('threeStarsInTheSouth')
      if (enclosed(c, d) && d.low < c.low && e.short && e.green && e.close < d.close)
        add('uniqueThreeRiverBottom')
    }
  }
  if (!b) return
  if (
    b.declines &&
    b.red &&
    b.maru &&
    c.red &&
    c.maru &&
    c.close < b.close &&
    d.red &&
    d.longHead &&
    d.open < c.low &&
    d.high > c.close &&
    e.red &&
    e.maru &&
    e.top > d.high &&
    e.bottom < d.low
  )
    add('concealingBabySwallow')
  if (
    a &&
    a.advances &&
    a.green &&
    a.long &&
    b.red &&
    b.low > a.high &&
    c.short &&
    d.short &&
    within(c.close, a) &&
    within(d.close, a) &&
    d.close < c.close &&
    e.green &&
    e.close > b.open
  )
    add('matHold')
}

type Extremum = Point & { first: number }
function fractal(high: boolean, sides: number) {
  let pending: Extremum | null = null
  return (all: Candle[], i: number): Extremum | null => {
    const key = high ? 'high' : 'low'
    const price = all[i][key]
    const sign = high ? 1 : -1
    if (pending) {
      const delta = (price - pending.price) * sign
      if (delta === 0) {
        pending = { ...pending, index: i }
        return null
      }
      if (delta < 0) {
        if (i - pending.index < sides) return null
        const confirmed = pending
        pending = null
        return confirmed
      }
      pending = null
    }
    if (i < sides) return null
    for (let k = i - sides; k < i; k++) if ((price - all[k][key]) * sign <= 0) return null
    pending = { index: i, price, first: i - sides }
    return null
  }
}

function stepSwing(cfg: CandleSettings) {
  let anchor: (Point & { high: boolean }) | null = null
  return (all: Candle[], i: number, events: PatternEvent[]) => {
    if (i < 2) return
    const a = all[i - 2],
      b = all[i - 1],
      c = all[i]
    const high = b.high > a.high && b.high > c.high
    const low = b.low < a.low && b.low < c.low
    if (high === low) return
    const candidate = { index: i - 1, price: high ? b.high : b.low, high }
    if (!anchor || anchor.high === high) {
      if (!anchor || (candidate.price - anchor.price) * (high ? 1 : -1) > 0) anchor = candidate
      return
    }
    const threshold =
      (anchor.price * cfg.stepPercent) / 100 + cfg.stepAmount + (cfg.stepAtr ? cfg.stepAtr * b.atr : 0)
    const movement = (candidate.price - anchor.price) * (high ? 1 : -1)
    const eps = 4 * Number.EPSILON * Math.max(anchor.price, candidate.price, threshold)
    if (!(movement > threshold + eps)) return
    const previous = anchor
    anchor = candidate
    const steps = (first: Candle, next: Candle) =>
      high
        ? next.red && next.open <= first.top && next.open > first.bottom && next.close < first.bottom
        : next.green && next.open >= first.bottom && next.open < first.top && next.close > first.top
    if (!steps(a, b) && !steps(b, c)) return
    events.push({
      id: high ? 'zigZagStepPatternDown' : 'zigZagStepPatternUp',
      start: previous.index,
      end: i,
      pivots: [previous, candidate],
      guides: [],
      candle: { threshold, movement },
    })
  }
}

// The outer scanner validates bars and settings once. Only this symbol's
// immutable history is read. Each signal is emitted at confirmation time.
export function candleMatcher(bars: Bar[], config: Partial<CandleSettings>) {
  const cfg = { ...candleDefaults, ...config }
  const all = facts(bars, cfg),
    reversed = all.map(mirror)
  const upper = fractal(true, cfg.fractalSides),
    lower = fractal(false, cfg.fractalSides)
  const step = stepSwing(cfg)
  return (i: number, events: PatternEvent[]) => {
    const hi = upper(all, i),
      lo = lower(all, i)
    const pivot = hi ?? lo
    if (pivot && !(hi && lo) && all[i].high > all[i].low) {
      events.push({
        id: hi ? 'williamsFractalDown' : 'williamsFractalUp',
        start: pivot.first,
        end: i,
        pivots: [{ price: pivot.price, index: pivot.index }],
        guides: [],
        candle: { sides: cfg.fractalSides },
      })
    }
    if (all[i].high === all[i].low) return
    step(all, i, events)
    const add = (id: CandleId) => {
      const { length, context } = additionalCandles[id]
      if (i + 1 < candleMinimum(id, cfg)) return
      const start = i - length + 1
      for (let j = start; j <= i; j++) if (all[j].high === all[j].low) return
      const candle: CandleMeasurement = {}
      if (context !== 'trend') {
        candle.mean = all[start].mean
        candle.lookback = cfg.bodyLookback
      }
      if (context !== 'body') {
        candle.trend = cfg.trendCloses
        if (cfg.trendMethod === 'slope') candle.slope = all[start].slope
      }
      events.push({ id, start, end: i, pivots: [], guides: [], candle })
    }
    paired(all, i, true, all[i].up, add)
    paired(reversed, i, false, all[i].up, add)
    single(all, i, cfg, add)
  }
}
