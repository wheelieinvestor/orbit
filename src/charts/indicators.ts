import { readStroke, type Stroke } from './studyLines.ts'
import {
  mean,
  weighted,
  ratio,
  strength,
  spread,
  extrema,
  directional,
  trueRanges,
  type Num,
} from './indicatorMath.ts'
import { moreStudies, calculateMore } from './extendedIndicators.ts'
import { signalStudies, isSignal } from './studySignals.ts'
import { calculateSignal } from './studySignalMath.ts'
import { additionalStudies, isAdditional } from './studyExtensions.ts'
import { calculateAdditional } from './studyExtensionMath.ts'
import type { Bar } from '../../shared/model.ts'

export interface Entry {
  name: string
  short: string
  group: 'Overlay' | 'Momentum' | 'Volatility' | 'Volume'
  period: number
  factor?: number
  factorLabel?: string
  secondary?: 'slow' | 'length' | 'level' | 'lower'
  event?: boolean
  session?: 'prior' | 'intraday'
  color: string
  levels?: number[]
  volume?: boolean
  note?: string
}
const aqua = '#59dcce',
  pink = '#ff93c1',
  blue = '#77c1ff',
  amber = '#ffbf66',
  violet = '#caa5ff',
  green = '#98d877'
const catalog = {
  bb: { name: 'Bollinger Bands', short: 'BB', group: 'Overlay', period: 20, factor: 2, color: aqua },
  kc: { name: 'Keltner Channels', short: 'KC', group: 'Overlay', period: 20, factor: 2, color: pink },
  dc: { name: 'Donchian Channels', short: 'DC', group: 'Overlay', period: 20, color: blue },
  trend: { name: 'Supertrend', short: 'ST', group: 'Overlay', period: 10, factor: 3, color: green },
  wma: { name: 'Weighted MA', short: 'WMA', group: 'Overlay', period: 20, color: amber },
  hma: { name: 'Hull MA', short: 'HMA', group: 'Overlay', period: 16, color: aqua },
  rma: { name: 'Wilder’s MA', short: 'RMA', group: 'Overlay', period: 14, color: pink },
  vwma: {
    name: 'Volume weighted MA',
    short: 'VWMA',
    group: 'Overlay',
    period: 20,
    color: green,
    volume: true,
  },
  dema: { name: 'Double EMA', short: 'DEMA', group: 'Overlay', period: 21, color: blue },
  tema: { name: 'Triple EMA', short: 'TEMA', group: 'Overlay', period: 21, color: violet },
  regression: { name: 'Linear regression', short: 'LinReg', group: 'Overlay', period: 20, color: amber },
  rsi: { name: 'RSI', short: 'RSI', group: 'Momentum', period: 14, color: violet, levels: [30, 70] },
  stoch: {
    name: 'Stochastic %K / %D',
    short: 'Stoch',
    group: 'Momentum',
    period: 14,
    color: blue,
    levels: [20, 80],
  },
  stochRsi: {
    name: 'Stochastic RSI',
    short: 'StochRSI',
    group: 'Momentum',
    period: 14,
    color: green,
    levels: [20, 80],
  },
  adx: { name: 'ADX and ±DI', short: 'ADX', group: 'Momentum', period: 14, color: amber, levels: [25] },
  cci: {
    name: 'Commodity Channel Index',
    short: 'CCI',
    group: 'Momentum',
    period: 20,
    color: aqua,
    levels: [-100, 100],
  },
  williams: {
    name: 'Williams %R',
    short: '%R',
    group: 'Momentum',
    period: 14,
    color: pink,
    levels: [-80, -20],
  },
  roc: {
    name: 'Rate of change (%)',
    short: 'ROC',
    group: 'Momentum',
    period: 12,
    color: blue,
    levels: [0],
  },
  momentum: { name: 'Momentum', short: 'MOM', group: 'Momentum', period: 10, color: amber, levels: [0] },
  trix: { name: 'TRIX', short: 'TRIX', group: 'Momentum', period: 15, color: violet, levels: [0] },
  atr: { name: 'Average true range', short: 'ATR', group: 'Volatility', period: 14, color: amber },
  atrPct: { name: 'ATR as % of close', short: 'ATR%', group: 'Volatility', period: 14, color: blue },
  sigma: { name: 'Standard deviation', short: 'StdDev', group: 'Volatility', period: 20, color: aqua },
  bandwidth: {
    name: 'Bollinger bandwidth (%)',
    short: 'BBW',
    group: 'Volatility',
    period: 20,
    factor: 2,
    color: pink,
  },
  percentB: {
    name: 'Bollinger %B',
    short: '%B',
    group: 'Volatility',
    period: 20,
    factor: 2,
    color: green,
    levels: [0, 1],
  },
  mfi: {
    name: 'Money Flow Index',
    short: 'MFI',
    group: 'Volume',
    period: 14,
    color: aqua,
    levels: [20, 80],
    volume: true,
  },
  cmf: {
    name: 'Chaikin money flow',
    short: 'CMF',
    group: 'Volume',
    period: 20,
    color: blue,
    levels: [0],
    volume: true,
  },
  obv: {
    name: 'On-balance volume',
    short: 'OBV',
    group: 'Volume',
    period: 0,
    color: green,
    volume: true,
  },
  ad: {
    name: 'Accumulation / distribution',
    short: 'A/D',
    group: 'Volume',
    period: 0,
    color: pink,
    volume: true,
    note: 'AccDist line. Cumulative volume × close location value. Separate from the market-phase study.',
  },
  rvol: {
    name: 'Relative volume',
    short: 'RVOL',
    group: 'Volume',
    period: 20,
    color: violet,
    volume: true,
    levels: [1],
  },
  ...moreStudies,
  ...signalStudies,
  ...additionalStudies,
} satisfies Record<string, Entry>
export type Indicator = keyof typeof catalog
export const studies: Record<Indicator, Entry> = catalog
export const ids = Object.keys(catalog) as Indicator[]
export interface Selection {
  stroke?: Stroke
  hidden?: true
  id: Indicator
  period: number
  factor: number
}
export const lower = (id: Indicator) => studies[id].group !== 'Overlay'
export const maximum = (id: Indicator) => (lower(id) ? 3 : 8)
// Store a study's second numeric control in the existing display-file slot.
// A slow length must be strictly longer than its paired fast length.
export function secondaryRange(kind: Entry['secondary'], period: number) {
  if (!kind) return { min: 0.1, max: 20, step: 0.1 }
  return {
    min: kind === 'slow' ? period + 1 : 1,
    max: kind === 'level' ? 99 : kind === 'lower' ? 49 : 500,
    step: 1,
  }
}
export const newStudy = (id: Indicator): Selection => ({
  id,
  period: studies[id].period,
  factor: studies[id].factor ?? 1,
})
export function selections(value: unknown): Selection[] {
  const valid: Selection[] = []
  if (Array.isArray(value))
    for (const item of value.slice(0, ids.length)) {
      if (!item || !ids.includes(item.id)) continue
      const { id, period, factor } = item as Selection
      if (
        valid.some((x) => x.id === id) ||
        valid.filter((x) => lower(x.id) === lower(id)).length >= maximum(id)
      )
        continue
      if (studies[id].period && (!Number.isInteger(period) || period < 2 || period > 500)) continue
      if (studies[id].factor) {
        const { min, max, step } = secondaryRange(studies[id].secondary, period)
        if (
          !Number.isFinite(factor) ||
          factor < min ||
          factor > max ||
          (step === 1 && !Number.isInteger(factor))
        )
          continue
      }
      const stroke = readStroke(item.stroke)
      valid.push({
        ...(stroke ? { stroke } : {}),
        ...(item.hidden === true ? { hidden: true } : {}),
        id,
        period: studies[id].period ? period : 0,
        factor: studies[id].factor ? factor : 1,
      })
    }
  return valid
}

export interface Layer {
  label: string
  color: string
  values: number[]
}
export interface IndicatorData extends Selection {
  lines: Layer[]
}
export function calculate(
  bars: readonly Bar[],
  selection: Selection,
  starts?: ReadonlySet<number>,
): IndicatorData {
  const { id, period: n, factor } = selection
  const def = studies[id]
  const lines: Layer[] = []
  const plot = (values: Num, label = def.short, color = def.color) =>
    lines.push({ values, label, color })
  const c = bars.map((b) => b.close)
  const typical = () => bars.map((b) => (b.high + b.low + b.close) / 3)
  const volume = () => bars.map((b) => b.volume ?? NaN)
  const delta = (x: Num) => x.map((v, i) => v - x[i - 1])
  const ema = (x: Num) => mean(x, n, 2 / (n + 1))
  const smooth = (x: Num) => mean(x, n, 1 / n)
  const ranges = () => trueRanges(bars)
  const channels = (basis: Num, width: Num) => {
    plot(
      basis.map((v, i) => v + factor * width[i]),
      'Upper',
    )
    plot(basis, 'Mid', def.color + '99')
    plot(
      basis.map((v, i) => v - factor * width[i]),
      'Lower',
    )
  }
  switch (id) {
    case 'rma':
      plot(smooth(c))
      break
    case 'wma':
      plot(weighted(c, n))
      break
    case 'hma': {
      const full = weighted(c, n)
      const partial = weighted(c, Math.floor(n / 2))
      plot(
        weighted(
          full.map((f, i) => 2 * partial[i] - f),
          Math.round(Math.sqrt(n)),
        ),
      )
      break
    }
    case 'regression': {
      const w = weighted(c, n),
        avg = mean(c, n)
      plot(avg.map((m, i) => 3 * w[i] - 2 * m))
      break
    }
    case 'dema':
    case 'tema':
    case 'trix': {
      const one = ema(c),
        two = ema(one)
      if (id === 'dema') plot(one.map((v, i) => 2 * v - two[i]))
      else {
        const three = ema(two)
        if (id === 'tema') plot(three.map((v, i) => 3 * (one[i] - two[i]) + v))
        else plot(three.map((v, i) => 100 * (ratio(v, three[i - 1]) - 1)))
      }
      break
    }
    case 'bb':
    case 'sigma':
    case 'percentB':
    case 'bandwidth': {
      const m = mean(c, n),
        sd = spread(c, m, n)
      if (id === 'bb') channels(m, sd)
      else if (id === 'sigma') plot(sd)
      else if (id === 'bandwidth') plot(m.map((x, i) => 200 * factor * ratio(sd[i], x)))
      else plot(m.map((x, i) => 0.5 + ratio(c[i] - x, 2 * factor * sd[i])))
      break
    }
    case 'kc':
      channels(ema(c), smooth(ranges()))
      break
    case 'atr':
      plot(smooth(ranges()))
      break
    case 'atrPct':
      plot(smooth(ranges()).map((v, i) => 100 * ratio(v, c[i])))
      break
    case 'trend': {
      const atr = smooth(ranges())
      let top = NaN,
        bottom = NaN,
        rising = false
      const up: Num = [],
        down: Num = []
      bars.forEach((b, i) => {
        const hi = (b.high + b.low) / 2 + factor * atr[i],
          lo = (b.high + b.low) / 2 - factor * atr[i]
        if (!Number.isFinite(top) || hi < top || c[i - 1] > top) top = hi
        if (!Number.isFinite(bottom) || lo > bottom || c[i - 1] < bottom) bottom = lo
        rising = rising ? c[i] >= bottom : c[i] > top
        up.push(rising ? bottom : NaN)
        down.push(rising ? NaN : top)
      })
      plot(up, 'Up', green)
      plot(down, 'Down', '#ff7c80')
      break
    }
    case 'rsi':
      plot(strength(delta(c), n, true))
      break
    case 'dc':
    case 'stoch':
    case 'williams':
    case 'stochRsi': {
      const x = id === 'stochRsi' ? strength(delta(c), n, true) : null
      const hi = extrema(x ?? bars.map((b) => b.high), n, 1),
        lo = extrema(x ?? bars.map((b) => b.low), n, -1)
      if (id === 'dc') {
        plot(hi, 'High')
        plot(
          hi.map((v, i) => (v + lo[i]) / 2),
          'Mid',
          def.color + '99',
        )
        plot(lo, 'Low')
        break
      }
      const k = (x ?? c).map((v, i) => 100 * ratio(v - lo[i], hi[i] - lo[i]))
      if (id === 'williams') plot(k.map((v) => v - 100))
      else {
        plot(k, '%K')
        plot(mean(k, 3), '%D', amber)
      }
      break
    }
    case 'adx': {
      const { pos, neg, adx } = directional(bars, n)
      plot(adx)
      plot(pos, '+DI', green)
      plot(neg, '−DI', '#ff7c80')
      break
    }
    case 'cci': {
      const x = typical(),
        m = mean(x, n),
        dev = spread(x, m, n, true)
      plot(x.map((v, i) => ratio(v - m[i], 0.015 * dev[i])))
      break
    }
    case 'roc':
      plot(c.map((v, i) => 100 * (ratio(v, c[i - n]) - 1)))
      break
    case 'momentum':
      plot(c.map((v, i) => v - c[i - n]))
      break
    case 'mfi': {
      const x = typical(),
        v = volume()
      plot(
        strength(
          delta(x).map((d, i) => Math.sign(d) * x[i] * v[i]),
          n,
          false,
        ),
      )
      break
    }
    case 'rvol':
    case 'vwma': {
      const v = volume(),
        avg = mean(v, n)
      const x =
        id === 'rvol'
          ? v
          : mean(
              v.map((q, i) => q * c[i]),
              n,
            )
      plot(x.map((q, i) => ratio(q, avg[i])))
      break
    }
    case 'cmf':
    case 'ad':
    case 'obv': {
      const v = volume()
      const flow = bars.map(({ high, low, close }, i) => {
        if (id === 'obv') return (i ? Math.sign(close - c[i - 1]) : 0) * v[i]
        return (high === low ? 0 : (2 * close - high - low) / (high - low)) * v[i]
      })
      if (id === 'cmf') {
        const avg = mean(v, n)
        plot(mean(flow, n).map((q, i) => ratio(q, avg[i])))
      } else {
        let total = 0
        plot(flow.map((v) => (total += v)))
      }
      break
    }
    default:
      if (isSignal(id)) {
        // Reuse the exact underlying plot for each crossover. The source
        // type excludes all derived signals, so references cannot recurse.
        calculateSignal(id, bars, c, n, factor, plot, (key, period, scale) => {
          const base = newStudy(key)
          return calculate(
            bars,
            { ...base, period: period ?? base.period, factor: scale ?? base.factor },
            starts,
          ).lines.map((l) => l.values)
        })
      } else if (isAdditional(id)) {
        calculateAdditional(id, bars, c, n, factor, (values, label, color) =>
          plot(
            values.map((v) => (Number.isFinite(v) ? v : NaN)),
            label,
            color,
          ),
        )
      } else calculateMore(id, bars, c, n, factor, plot, starts)
  }
  if (selection.stroke) {
    const primary = lines[0]?.color.slice(0, 7)
    for (const line of lines) {
      if (line.color.slice(0, 7) === primary) line.color = selection.stroke.color + line.color.slice(7)
    }
  }
  return { ...selection, lines }
}
