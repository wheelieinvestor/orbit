import type { Bar } from '../../shared/model.ts'
import { mean, weighted, ratio, extrema, spread, trueRanges, type Num } from './indicatorMath.ts'

import {
  aqua,
  pink,
  blue,
  amber,
  violet,
  green,
  red,
  overlay,
  momentum,
  volatility,
  flow,
} from './studyCatalog.ts'
import { additions } from './studyEntries.ts'
import { calculateAdditions } from './studyAdditions.ts'

export const moreStudies = {
  ichimoku: overlay('Ichimoku cloud', 'Ichi', 0, aqua, {
    note: '9 / 26 / 52. Spans shift 26 bars forward within loaded history. No lagging close.',
  }),
  sar: overlay('Parabolic SAR', 'SAR', 0, amber, {
    note: 'Acceleration starts at 0.02, increases by 0.02 and caps at 0.20.',
  }),
  pivots: overlay('Classic pivot points', 'Pivot', 0, blue, {
    session: 'prior',
    note: 'Uses the prior loaded New York date intraday, or the preceding bar on daily and weekly charts.',
  }),
  vwapBands: overlay('Session VWAP bands', 'VWAP σ', 0, violet, {
    session: 'intraday',
    volume: true,
    factor: 2,
    note: 'Volume-weighted deviation of typical prices within each loaded New York date. Intraday only.',
  }),
  chandelier: overlay('Chandelier exit', 'Chand', 22, green, {
    factor: 3,
    note: 'Rolling high minus ATR multiple and rolling low plus ATR multiple.',
  }),
  kama: overlay('Kaufman adaptive MA', 'KAMA', 10, pink, {
    note: 'Efficiency window with fast and slow constants of 2 and 30.',
  }),
  alma: overlay('Arnaud Legoux MA', 'ALMA', 9, blue, {
    note: 'Gaussian weights with offset 0.85 and sigma 6.',
  }),
  mcginley: overlay('McGinley dynamic', 'McG', 14, aqua, {
    note: 'SMA seed. Adjustment denominator uses period × (close / prior line)⁴. A zero close restarts the seed.',
  }),
  hilo: overlay('High / low MA channel', 'HiLo', 20, green),
  zlema: overlay('Zero-lag EMA', 'ZLEMA', 20, amber),
  aroon: momentum('Aroon up / down', 'Aroon', 25, green, [30, 70]),
  cmo: momentum('Chande momentum', 'CMO', 14, blue, [-50, 50]),
  tsi: momentum(
    'True strength index',
    'TSI',
    25,
    aqua,
    [0],
    'Double EMA of close changes and absolute changes. Second length is half the first, rounded up.',
  ),
  vortex: momentum('Vortex indicator', 'VI', 14, green, [1]),
  chop: momentum('Choppiness index', 'CHOP', 14, violet, [38.2, 61.8]),
  dpo: momentum(
    'Detrended price',
    'DPO',
    20,
    pink,
    [0],
    'Trailing calculation only. The earlier close is compared with the current simple average.',
  ),
  fisher: momentum('Fisher transform', 'Fisher', 10, amber),
  ultimate: momentum(
    'Ultimate oscillator',
    'UO',
    7,
    aqua,
    [30, 70],
    'Uses 1×, 2× and 4× the selected length with 4 / 2 / 1 weights.',
  ),
  efficiency: momentum('Kaufman efficiency ratio', 'ER', 10, blue, []),
  ppo: momentum(
    'Percentage price oscillator',
    'PPO',
    0,
    violet,
    [0],
    '12 / 26 EMA difference as a percentage of the slow average with a 9 EMA signal.',
  ),
  elder: momentum('Elder ray bull / bear power', 'Elder', 13, green),
  awesome: momentum(
    'Awesome oscillator',
    'AO',
    0,
    amber,
    [0],
    '5-bar minus 34-bar average of high / low midpoints.',
  ),
  slope: momentum(
    'Linear regression slope',
    'Slope',
    20,
    pink,
    [0],
    'Change in price per bar along the fitted line.',
  ),
  rSquared: momentum(
    'Regression R²',
    'R²',
    20,
    aqua,
    [],
    'Fraction of close variance explained by a straight line through time.',
  ),
  donWidth: volatility('Donchian width (%)', 'DCW', 20, blue),
  squeeze: volatility('Squeeze pressure', 'Squeeze', 20, amber, {
    factor: 1.5,
    levels: [0],
    note: 'Below zero when 2σ Bollinger Bands fit inside the Keltner channel. Above zero measures expansion in ATR units.',
  }),
  parkinson: volatility('Parkinson volatility (%)', 'Park', 20, green, {
    note: 'High / low log-range volatility per bar, without annualization.',
  }),
  realized: volatility('Log return volatility (%)', 'Log σ', 20, pink, {
    note: 'Population standard deviation of close log returns per bar.',
  }),
  ulcer: volatility('Ulcer index', 'UI', 14, violet, {
    note: 'Root mean square of drawdowns from rolling highs of closing prices.',
  }),
  pvt: flow('Price volume trend', 'PVT', 0, aqua),
  chaikin: flow(
    'Chaikin oscillator',
    'Chaikin',
    0,
    pink,
    [0],
    '3 EMA minus 10 EMA of accumulation / distribution.',
  ),
  force: flow('Elder force index', 'Force', 13, green),
  ease: flow(
    'Ease of movement',
    'EMV',
    14,
    blue,
    [0],
    'Midpoint change × bar range, scaled to 100 million shares and smoothed.',
  ),
  pvi: flow(
    'Positive / negative volume index',
    'PVI',
    0,
    violet,
    [],
    'Each starts at 1,000 and compounds close returns only as volume increases or decreases.',
  ),
  pvo: flow(
    'Percentage volume oscillator',
    'PVO',
    0,
    amber,
    [0],
    '12 / 26 volume EMA difference relative to the slow average with a 9 EMA signal.',
  ),
  ...additions,
}

type Plot = (values: Num, label?: string, color?: string) => void
const ema = (x: Num, n: number) => mean(x, n, 2 / (n + 1))
const abs = (x: Num) => x.map(Math.abs)
const change = (x: Num) => x.map((v, i) => v - x[i - 1])
const midpoint = (h: Num, l: Num, n: number) => {
  const hi = extrema(h, n, 1),
    lo = extrema(l, n, -1)
  return hi.map((v, i) => (v + lo[i]) / 2)
}

// Direction is first known at the second bar. Clamp the next projection to
// the last two lows (or highs), and reset acceleration on a reversal.
function parabolic(h: Num, l: Num, c: Num) {
  let up = c[1] >= c[0],
    extreme = NaN,
    sar = NaN,
    accel = 0.02
  return c.map((_, i) => {
    if (!i) return NaN
    if (i === 1) {
      extreme = up ? Math.max(h[0], h[1]) : Math.min(l[0], l[1])
      return (sar = up ? Math.min(l[0], l[1]) : Math.max(h[0], h[1]))
    }
    const projection = sar + accel * (extreme - sar)
    sar = up ? Math.min(projection, l[i - 1], l[i - 2]) : Math.max(projection, h[i - 1], h[i - 2])
    if (up ? l[i] <= sar : h[i] >= sar) {
      sar = up ? Math.max(extreme, h[i]) : Math.min(extreme, l[i])
      up = !up
      extreme = up ? h[i] : l[i]
      accel = 0.02
    } else if (up ? h[i] > extreme : l[i] < extreme) {
      extreme = up ? h[i] : l[i]
      accel = Math.min(0.2, accel + 0.02)
    }
    return sar
  })
}

function pivotLevels(bars: readonly Bar[], starts: ReadonlySet<number> | undefined, plot: Plot) {
  const p: Num = [],
    r1: Num = [],
    r2: Num = [],
    s1: Num = [],
    s2: Num = []
  let high = -Infinity,
    low = Infinity,
    prevHigh = NaN,
    prevLow = NaN,
    pivot = NaN
  bars.forEach((b, i) => {
    if (i && (!starts || starts.has(b.time))) {
      prevHigh = high
      prevLow = low
      pivot = (high + low + bars[i - 1].close) / 3
      high = -Infinity
      low = Infinity
    }
    high = Math.max(high, b.high)
    low = Math.min(low, b.low)
    p.push(pivot)
    r1.push(2 * pivot - prevLow)
    s1.push(2 * pivot - prevHigh)
    r2.push(pivot + (prevHigh - prevLow))
    s2.push(pivot - (prevHigh - prevLow))
  })
  plot(p, 'P')
  plot(r1, 'R1', red)
  plot(s1, 'S1', green)
  plot(r2, 'R2', '#ff998b')
  plot(s2, 'S2', '#7fc9a5')
}

// Weighted Welford update avoids subtracting nearly equal squared prices.
function sessionBands(
  bars: readonly Bar[],
  starts: ReadonlySet<number> | undefined,
  factor: number,
  plot: Plot,
) {
  const top: Num = [],
    avg: Num = [],
    bottom: Num = []
  let weight = 0,
    m = 0,
    m2 = 0,
    complete = false
  for (const { time, volume, high, low, close } of bars) {
    if (starts?.has(time)) {
      weight = m = m2 = 0
      complete = true
    }
    if (volume === null) complete = false
    if (complete && volume !== null && volume > 0) {
      const price = (high + low + close) / 3,
        difference = price - m
      weight += volume
      m += (volume / weight) * difference
      m2 += volume * difference * (price - m)
    }
    const center = complete && weight > 0 ? m : NaN
    const width = factor * Math.sqrt(Math.max(0, m2 / weight))
    top.push(center + width)
    avg.push(center)
    bottom.push(center - width)
  }
  plot(top, 'Upper')
  plot(avg, 'VWAP', blue)
  plot(bottom, 'Lower')
}

export function calculateMore(
  id: keyof typeof moreStudies,
  bars: readonly Bar[],
  c: Num,
  n: number,
  factor: number,
  plot: Plot,
  starts?: ReadonlySet<number>,
) {
  const h = bars.map((b) => b.high),
    l = bars.map((b) => b.low)
  const midpointPrice = () => h.map((v, i) => (v + l[i]) / 2)
  const volume = () => bars.map((b) => b.volume ?? NaN)
  const tr = () => trueRanges(bars)
  const atr = () => mean(tr(), n, 1 / n)
  switch (id) {
    case 'ichimoku': {
      const conversion = midpoint(h, l, 9),
        base = midpoint(h, l, 26),
        slow = midpoint(h, l, 52)
      plot(conversion, 'Tenkan', blue)
      plot(base, 'Kijun', amber)
      plot(
        c.map((_, i) => (i >= 26 ? (conversion[i - 26] + base[i - 26]) / 2 : NaN)),
        'Span A',
        green,
      )
      plot(
        c.map((_, i) => slow[i - 26] ?? NaN),
        'Span B',
        red,
      )
      break
    }
    case 'sar':
      plot(parabolic(h, l, c))
      break
    case 'pivots':
      pivotLevels(bars, starts, plot)
      break
    case 'vwapBands':
      sessionBands(bars, starts, factor, plot)
      break
    case 'chandelier': {
      const width = atr()
      plot(
        extrema(h, n, 1).map((x, i) => x - factor * width[i]),
        'Long',
      )
      plot(
        extrema(l, n, -1).map((x, i) => x + factor * width[i]),
        'Short',
        red,
      )
      break
    }
    case 'mcginley': {
      let last = NaN
      const seed = mean(
        c.map((v) => (v === 0 ? NaN : v)),
        n,
      )
      plot(
        c.map((v, i) => {
          if (!Number.isFinite(last) || !last || !v) return (last = seed[i])
          const next = last + ratio(v - last, n * (v / last) ** 4)
          return (last = Number.isFinite(next) ? next : NaN)
        }),
      )
      break
    }
    case 'alma': {
      const weights = Array.from({ length: n }, (_, i) =>
        Math.exp(-((i - 0.85 * (n - 1)) ** 2) / (2 * (n / 6) ** 2)),
      )
      const sum = weights.reduce((a, b) => a + b, 0)
      plot(
        c.map((_, i) =>
          i < n - 1 ? NaN : weights.reduce((a, w, j) => a + w * c[i - n + 1 + j], 0) / sum,
        ),
      )
      break
    }
    case 'hilo':
      plot(mean(h, n), 'High')
      plot(mean(l, n), 'Low', red)
      break
    case 'zlema': {
      const lag = Math.floor((n - 1) / 2)
      plot(
        ema(
          c.map((x, i) => 2 * x - c[i - lag]),
          n,
        ),
      )
      break
    }
    case 'kama':
    case 'efficiency':
    case 'cmo': {
      const moves = mean(abs(change(c)), n)
      const efficiency = c.map((x, i) => (moves[i] === 0 ? 0 : ratio(x - c[i - n], n * moves[i])))
      if (id === 'efficiency') plot(abs(efficiency))
      else if (id === 'cmo') plot(efficiency.map((v) => 100 * v))
      else {
        const seed = mean(c, n)
        let last = NaN
        plot(
          c.map((v, i) => {
            if (i < n) return (last = seed[i])
            const rate = Math.abs(efficiency[i]) * (2 / 3 - 2 / 31) + 2 / 31
            return (last += rate * rate * (v - last))
          }),
        )
      }
      break
    }
    case 'aroon': {
      const scale = (x: number) => 100 * (1 - x / n)
      plot(extrema(h, n + 1, 1, true).map(scale), 'Up')
      plot(extrema(l, n + 1, -1, true).map(scale), 'Down', red)
      break
    }
    case 'tsi': {
      const twice = (x: Num) => ema(ema(x, n), Math.ceil(n / 2)),
        d = change(c),
        avg = twice(abs(d))
      plot(twice(d).map((v, i) => 100 * ratio(v, avg[i])))
      break
    }
    case 'vortex': {
      const avg = mean(tr(), n)
      const vi = (x: Num, y: Num) =>
        mean(
          x.map((v, i) => Math.abs(v - y[i - 1])),
          n,
        ).map((v, i) => ratio(v, avg[i]))
      plot(vi(h, l), '+VI')
      plot(vi(l, h), '−VI', red)
      break
    }
    case 'chop':
    case 'donWidth': {
      const high = extrema(h, n, 1),
        low = extrema(l, n, -1),
        ranges = mean(tr(), n)
      plot(
        high.map((v, i) => {
          if (id === 'donWidth') return 200 * ratio(v - low[i], v + low[i])
          const q = ratio(n * ranges[i], v - low[i])
          return q > 0 ? (100 * Math.log(q)) / Math.log(n) : NaN
        }),
      )
      break
    }
    case 'dpo':
      plot(mean(c, n).map((m, i) => c[i - Math.floor(n / 2) - 1] - m))
      break
    case 'fisher': {
      const x = midpointPrice(),
        hi = extrema(x, n, 1),
        lo = extrema(x, n, -1)
      let smooth = 0,
        fisher = 0
      const result = x.map((v, i) => {
        if (i < n - 1) return NaN
        const norm = hi[i] === lo[i] ? 0 : (2 * (v - lo[i])) / (hi[i] - lo[i]) - 1
        smooth = Math.max(-0.999, Math.min(0.999, 0.33 * norm + 0.67 * smooth))
        return (fisher = Math.atanh(smooth) + 0.5 * fisher)
      })
      plot(result, 'Fisher')
      plot(
        result.map((_, i) => result[i - 1] ?? NaN),
        'Trigger',
        blue,
      )
      break
    }
    case 'ultimate': {
      const bp = c.map((v, i) => v - Math.min(l[i], c[i - 1]))
      const ranges = tr()
      const part = (length: number) => {
        const ar = mean(ranges, length)
        return mean(bp, length).map((v, i) => ratio(v, ar[i]))
      }
      const a = part(n),
        b = part(2 * n),
        d = part(4 * n)
      plot(a.map((v, i) => (100 * (4 * v + 2 * b[i] + d[i])) / 7))
      break
    }
    case 'ppo':
    case 'pvo': {
      const x = id === 'ppo' ? c : volume(),
        slow = ema(x, 26)
      const result = ema(x, 12).map((v, i) => 100 * ratio(v - slow[i], slow[i]))
      plot(result, moreStudies[id].short)
      plot(ema(result, 9), 'Signal', blue)
      break
    }
    case 'elder': {
      const basis = ema(c, n)
      plot(
        h.map((v, i) => v - basis[i]),
        'Bull',
      )
      plot(
        l.map((v, i) => v - basis[i]),
        'Bear',
        red,
      )
      break
    }
    case 'awesome': {
      const x = midpointPrice(),
        slow = mean(x, 34)
      plot(mean(x, 5).map((v, i) => v - slow[i]))
      break
    }
    case 'slope':
    case 'rSquared': {
      const avg = mean(c, n)
      const slope = weighted(c, n).map((v, i) => (6 * (v - avg[i])) / (n - 1))
      if (id === 'slope') plot(slope)
      else {
        const sd = spread(c, avg, n)
        plot(slope.map((v, i) => Math.min(1, ratio(v * v * (n * n - 1), 12 * sd[i] * sd[i]))))
      }
      break
    }
    case 'squeeze': {
      const avg = mean(c, n),
        basis = ema(c, n),
        width = atr()
      plot(
        spread(c, avg, n).map((sd, i) => ratio(2 * sd + Math.abs(avg[i] - basis[i]), width[i]) - factor),
      )
      break
    }
    case 'parkinson':
      plot(
        mean(
          h.map((v, i) => Math.log(v / l[i]) ** 2),
          n,
        ).map((v) => 100 * Math.sqrt(v / (4 * Math.LN2))),
      )
      break
    case 'realized': {
      const x = change(c.map(Math.log))
      plot(spread(x, mean(x, n), n).map((v) => 100 * v))
      break
    }
    case 'ulcer': {
      const highs = extrema(c, n, 1)
      plot(
        mean(
          c.map((v, i) => (1 - ratio(v, highs[i])) ** 2),
          n,
        ).map((v) => 100 * Math.sqrt(v)),
      )
      break
    }
    case 'pvt':
    case 'chaikin': {
      let total = 0
      const line = volume().map((v, i) => {
        const signed =
          id === 'pvt'
            ? i
              ? ratio(c[i] - c[i - 1], c[i - 1])
              : 0
            : h[i] === l[i]
              ? 0
              : (2 * c[i] - h[i] - l[i]) / (h[i] - l[i])
        return (total += signed * v)
      })
      if (id === 'pvt') plot(line)
      else {
        const slow = ema(line, 10)
        plot(ema(line, 3).map((v, i) => v - slow[i]))
      }
      break
    }
    case 'force': {
      const v = volume()
      plot(
        ema(
          change(c).map((d, i) => d * v[i]),
          n,
        ),
      )
      break
    }
    case 'ease': {
      const v = volume()
      plot(
        mean(
          change(midpointPrice()).map((d, i) => ratio(1e8 * d * (h[i] - l[i]), v[i])),
          n,
        ),
      )
      break
    }
    case 'pvi': {
      const v = volume()
      const index = (sign: number) => {
        let value = 1000
        return v.map((vol, i) => {
          if (!Number.isFinite(vol)) return (value = NaN)
          if (i && sign * (vol - v[i - 1]) > 0) value *= ratio(c[i], c[i - 1])
          return value
        })
      }
      plot(index(1), 'PVI')
      plot(index(-1), 'NVI', blue)
      break
    }
    default:
      calculateAdditions(id, bars, c, h, l, n, factor, plot, starts)
  }
}
