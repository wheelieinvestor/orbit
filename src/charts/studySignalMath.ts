import type { Bar } from '../../shared/model.ts'
import type { Indicator } from './indicators.ts'
import type { SignalId } from './studySignals.ts'
import { mean, extrema, ratio, spread, strength, trueRanges, type Num } from './indicatorMath.ts'
import { amber, blue, pink, red } from './studyCatalog.ts'
import { heikinAshi } from './chartModes.ts'
import { regressionWindow } from './studyRegression.ts'

type Source = (id: Exclude<Indicator, SignalId>, period?: number, factor?: number) => Num[]
type Plot = (values: Num, label?: string, color?: string) => void
const ema = (x: Num, n: number) => mean(x, n, 2 / (n + 1))
const minus = (a: Num, b: Num) => a.map((v, i) => v - b[i])
const change = (x: Num) => x.map((v, i) => v - x[i - 1])

// A cross requires consecutive observations. Exactly on the boundary is
// neutral. Moving off it can trigger once, moving onto it cannot.
function crosses(above: Num, below = above) {
  return above.map((v, i) => {
    if (
      !Number.isFinite(v) ||
      !Number.isFinite(above[i - 1]) ||
      !Number.isFinite(below[i]) ||
      !Number.isFinite(below[i - 1])
    )
      return NaN
    if (v > 0 && above[i - 1] <= 0) return 1
    if (below[i] < 0 && below[i - 1] >= 0) return -1
    return 0
  })
}
function reentry(x: Num, low: number) {
  return crosses(
    x.map((v) => v - low),
    x.map((v) => v - (100 - low)),
  )
}

function ultimateFilter(x: Num, n: number) {
  const angle = (Math.PI * Math.SQRT2) / n,
    radius = Math.exp(-angle)
  const a = 2 * radius * Math.cos(angle),
    b = -radius * radius
  const gain = (1 + a - b) / 4
  let previous = 0,
    prior = 0
  return x.map((value, i) => {
    if (i < 3) return value
    const highPass = gain * (value - x[i - 1] - (x[i - 1] - x[i - 2])) + a * previous + b * prior
    prior = previous
    previous = highPass
    return value - highPass
  })
}

function windowFilter(x: Num, n: number, hamming = false) {
  const weights = Array.from({ length: n }, (_, i) =>
    hamming
      ? Math.sin(((10 + (160 * i) / (n - 1)) * Math.PI) / 180)
      : 1 - Math.cos((2 * Math.PI * (i + 1)) / (n + 1)),
  )
  const total = weights.reduce((a, b) => a + b, 0)
  return x.map((center, i) => {
    if (i < n - 1) return NaN
    let value = 0
    for (let k = 0; k < n; k++) value += weights[k] * (x[i - k] - center)
    return center + value / total
  })
}

function dmiStochastic(osc: Num, n: number) {
  const top = extrema(osc, n, 1),
    bottom = extrema(osc, n, -1)
  const span = mean(minus(top, bottom), 3)
  return mean(minus(osc, bottom), 3).map((v, i) => 100 * ratio(v, span[i]))
}

function rsiTarget(c: Num, n: number, level: number) {
  const delta = change(c)
  const up = mean(
    delta.map((d) => Math.max(d, 0)),
    n,
    1 / n,
  )
  const down = mean(
    delta.map((d) => Math.max(-d, 0)),
    n,
    1 / n,
  )
  const target = level / (100 - level)
  return c.map((_, i) => {
    if (up[i - 1] === 0 && down[i - 1] === 0) return level === 50 ? c[i - 1] : NaN
    const gap = (n - 1) * (target * down[i - 1] - up[i - 1])
    const price = c[i - 1] + (gap < 0 ? gap / target : gap)
    return price >= 0 && Number.isFinite(price) ? price : NaN
  })
}

function macdPlots(id: SignalId, c: Num, fast: number, slow: number, plot: Plot) {
  const a = ema(c, fast),
    b = ema(c, slow),
    line = minus(a, b),
    signal = ema(line, 9)
  if (id === 'macdLines') {
    plot(line, 'MACD')
    plot(signal, 'Signal', amber)
  } else if (id === 'reverseMacd') {
    // MACD = constant from the two previous EMAs + (af - as) × close.
    // MACD equals its updated signal exactly when it equals the prior signal.
    const af = 2 / (fast + 1),
      as = 2 / (slow + 1)
    const prices = (target: Num | null) =>
      c.map((_, i) => {
        const base = (1 - af) * a[i - 1] - (1 - as) * b[i - 1]
        const price = ratio((target ? target[i - 1] : 0) - base, af - as)
        return price >= 0 ? price : NaN
      })
    const hold = prices(line)
    plot(hold, 'Hold')
    plot(prices(null), 'Zero', pink)
    plot(prices(signal), 'Signal', amber)
    plot(ema(hold, 9), 'Avg', blue)
  } else {
    const histogram = minus(line, signal)
    plot(id === 'macdCross' ? crosses(histogram) : histogram)
  }
}

function volumeFlow(id: 'moneyFlow' | 'tradeVolume', prices: Num, volumes: Num) {
  let direction = 0,
    total = 0
  return prices.map((v, i) => {
    if (!Number.isFinite(volumes[i])) return (total = NaN)
    if (!i) return total
    const sign = Math.sign(v - prices[i - 1])
    direction = id === 'tradeVolume' ? sign || direction : sign
    return (total += direction * volumes[i] * (id === 'moneyFlow' ? v : 1))
  })
}
export function calculateSignal(
  id: SignalId,
  bars: readonly Bar[],
  c: Num,
  n: number,
  factor: number,
  plot: Plot,
  source: Source,
) {
  const high = () => bars.map((b) => b.high),
    low = () => bars.map((b) => b.low)
  const volume = () => bars.map((b) => b.volume ?? NaN)
  const width = () => minus(extrema(high(), n, 1), extrema(low(), n, -1))
  switch (id) {
    case 'ultimateSmoother':
    case 'ultimateBands':
    case 'ultimateChannels': {
      const mid = ultimateFilter(c, n)
      if (id === 'ultimateSmoother') {
        plot(mid)
        break
      }
      const width =
        id === 'ultimateBands'
          ? mean(
              minus(c, mid).map((v) => v * v),
              n,
            ).map((v) => Math.sqrt(Math.max(0, v)))
          : ultimateFilter(trueRanges(bars), n).map((v) => (v >= 0 ? v : NaN))
      plot(
        mid.map((v, i) => v + factor * width[i]),
        'Upper',
      )
      plot(mid, 'Mid', amber)
      plot(
        mid.map((v, i) => v - factor * width[i]),
        'Lower',
      )
      break
    }
    case 'slowRsi':
    case 'slowVsi': {
      const x = minus(c, ema(c, factor))
      plot(strength(id === 'slowRsi' ? x : volume().map((v, i) => v * Math.sign(x[i])), n, true))
      break
    }
    case 'gapMomentum': {
      const gaps = bars.map((b, i) => b.open - c[i - 1])
      const down = mean(
        gaps.map((v) => Math.max(-v, 0)),
        n,
      )
      const line = mean(
        gaps.map((v) => Math.max(v, 0)),
        n,
      ).map((v, i) => ratio(v, down[i]))
      plot(line, 'Gaps')
      plot(mean(line, factor), 'Signal', blue)
      break
    }
    case 'impulse': {
      const macd = minus(ema(c, 12), ema(c, 26))
      const histogramDelta = change(minus(macd, ema(macd, 9)))
      plot(
        change(ema(c, n)).map((v, i) => {
          const d = histogramDelta[i]
          if (!Number.isFinite(v) || !Number.isFinite(d)) return NaN
          return v * d > 0 ? Math.sign(v) : 0
        }),
      )
      break
    }
    case 'displacedClose':
      plot(c.map((_, i) => c[i - n] ?? NaN))
      break
    case 'hann':
    case 'hamming':
      plot(windowFilter(c, n, id === 'hamming'))
      break
    case 'hannDiff': {
      const slow = windowFilter(c, n + factor)
      plot(windowFilter(c, n).map((v, i) => 100 * ratio(v - slow[i], slow[i])))
      break
    }
    case 'highestClose':
    case 'lowestClose': {
      const top = id === 'highestClose'
      plot(extrema(top ? high() : low(), n, top ? 1 : -1, true).map((age, i) => c[i - age] ?? NaN))
      break
    }
    case 'standardError':
    case 'errorBands': {
      const { end, error } = regressionWindow(c, n)
      if (id === 'standardError') plot(error)
      else {
        const mid = mean(end, 3),
          offset = mean(error, 3).map((v) => v * factor)
        plot(
          mid.map((v, i) => v + offset[i]),
          'Upper',
        )
        plot(mid, 'Mid', amber)
        plot(minus(mid, offset), 'Lower')
      }
      break
    }
    case 'priceAction':
      plot(bars.map((b) => (b.close - b.open + (b.close - b.low) + (b.close - b.high)) / 2))
      break
    case 'rangeVolume': {
      const tr = trueRanges(bars)
      plot(volume().map((v, i) => ratio(v, tr[i])))
      break
    }
    case 'pressureVolume':
    case 'bodyChaikin': {
      let total = 0
      const flow = bars.map(({ volume, open, close, high, low }) => {
        const part = high === low ? 0 : (close - open) / (high - low)
        return (total += part * (volume ?? NaN))
      })
      plot(id === 'pressureVolume' ? flow : minus(ema(flow, n), ema(flow, factor)))
      break
    }
    case 'emaPair':
    case 'maCross': {
      const fast = ema(c, n),
        slow = ema(c, factor)
      if (id === 'maCross') plot(crosses(minus(fast, slow)))
      else {
        plot(fast, 'Fast')
        plot(slow, 'Slow', amber)
      }
      break
    }
    case 'legacyEma': {
      let previous = NaN
      plot(
        c.map(
          (v) => (previous = Number.isFinite(previous) ? previous + (2 / (n + 1)) * (v - previous) : v),
        ),
      )
      break
    }
    case 'displacedSma':
    case 'displacedEma': {
      const avg = id === 'displacedEma' ? ema(c, n) : mean(c, n)
      plot(c.map((_, i) => avg[i - factor] ?? NaN))
      break
    }
    case 'averageBands':
    case 'averageWidth':
    case 'maDiff': {
      const fast = mean(c, n),
        slow = mean(c, factor)
      const difference = minus(fast, slow)
      if (id === 'maDiff') {
        plot(difference.map((v, i) => 100 * ratio(v, slow[i])))
        break
      }
      const rms = mean(
        difference.map((x) => x * x),
        factor,
      ).map((v) => Math.sqrt(Math.max(0, v)))
      if (id === 'averageWidth') {
        const span = rms.map((v) => 2 * v)
        plot(span, 'Width')
        plot(extrema(span, factor, -1), 'Min', blue)
      } else {
        plot(
          slow.map((v, i) => v + rms[i]),
          'Upper',
        )
        plot(slow, 'Slow', amber)
        plot(minus(slow, rms), 'Lower')
        plot(fast, 'Fast', pink)
      }
      break
    }
    case 'hiLoActivator': {
      const top = mean(high(), n),
        bottom = mean(low(), n)
      let side = 0
      plot(
        c.map((v, i) => {
          if (v > top[i]) side = 1
          else if (v < bottom[i]) side = -1
          return side > 0 ? bottom[i] : side < 0 ? top[i] : NaN
        }),
      )
      break
    }
    case 'reverseRsi':
      plot(rsiTarget(c, n, factor))
      break
    case 'reverseMacd':
    case 'macdHist':
    case 'macdLines':
    case 'macdCross':
      macdPlots(id, c, n, factor, plot)
      break
    case 'priceCross':
      plot(crosses(minus(c, ema(c, n))))
      break
    case 'bandsCross': {
      const [upper, , lower] = source('bb', n, factor)
      plot(crosses(minus(c, lower), minus(c, upper)))
      break
    }
    case 'sarCross':
      plot(crosses(minus(c, source('sar')[0])))
      break
    case 'adxCross':
      plot(crosses(source('adx', n)[0].map((v) => v - factor)))
      break
    case 'momentumCross':
    case 'rocCross':
      plot(crosses(source(id === 'rocCross' ? 'roc' : 'momentum', n)[0]))
      break
    case 'rsiCross':
    case 'mfiCross':
    case 'stochCross': {
      const idSource = id === 'rsiCross' ? 'rsi' : id === 'mfiCross' ? 'mfi' : 'slowStoch'
      plot(reentry(source(idSource, n)[0], id === 'rsiCross' ? factor : 20))
      break
    }
    case 'stochMacd': {
      const span = width()
      const x = minus(ema(c, 12), ema(c, 26)).map((v, i) => 100 * ratio(v, span[i]))
      plot(x, 'Value')
      plot(ema(x, 9), 'Signal', amber)
      break
    }
    case 'ergodic': {
      const x = source('tsi', n)[0]
      plot(minus(x, ema(x, 7)))
      break
    }
    case 'fullStoch':
    case 'stochDiff':
    case 'percentR': {
      const raw = source('stoch', n)[0]
      if (id === 'percentR') {
        plot(raw)
        break
      }
      const k = mean(raw, factor),
        d = mean(k, 3)
      if (id === 'stochDiff') plot(minus(k, d))
      else {
        plot(k, '%K')
        plot(d, '%D', amber)
      }
      break
    }
    case 'cciAverage':
      plot(mean(source('cci', n)[0], factor))
      break
    case 'heikinDiff': {
      const x = heikinAshi(bars).map((b) => b.close - b.open)
      plot(x, 'Body')
      plot(mean(x, n), 'SMA', amber)
      break
    }
    case 'gator': {
      const [jaw, teeth, lips] = source('alligator')
      plot(minus(jaw, teeth).map(Math.abs), 'Jaw')
      plot(
        minus(teeth, lips).map((v) => -Math.abs(v)),
        'Lips',
        red,
      )
      break
    }
    case 'dmiReversal':
    case 'dmiExtreme': {
      const x = dmiStochastic(source('dmiOsc', n)[0], id === 'dmiReversal' ? 10 : factor)
      plot(id === 'dmiReversal' ? crosses(minus(x, mean(x, 3))) : x)
      break
    }
    case 'stiffness': {
      const avg = mean(c, 100),
        sd = spread(c, avg, 100)
      const above = c.map((v, i) => (Number.isFinite(sd[i]) ? Number(v > avg[i] + 0.2 * sd[i]) : NaN))
      plot(mean(above, n).map((v) => 100 * v))
      break
    }
    case 'momentumDiff': {
      const avg = mean(c, n)
      const x = avg.map((v, i) => 100 * ratio(v, avg[i - factor]))
      plot(minus(x, mean(x, 3)))
      break
    }
    case 'sentiment': {
      const signs = mean(change(c).map(Math.sign), n)
      const a = ema(signs, n),
        b = ema(a, n)
      const x = ema(b, n).map((v, i) => 100 * (3 * (a[i] - b[i]) + v))
      const top = extrema(x, factor, 1),
        bottom = extrema(x, factor, -1)
      plot(x, 'SZO')
      plot(
        top.map((v, i) => 0.8 * v + 0.2 * bottom[i]),
        'Upper',
        pink,
      )
      plot(
        top.map((v, i) => 0.2 * v + 0.8 * bottom[i]),
        'Lower',
        blue,
      )
      break
    }
    case 'hlVolatility': {
      const avg = ema(c, n)
      plot(ema(width(), n).map((v, i) => 100 * ratio(v, avg[i])))
      break
    }
    case 'modifiedTr':
      plot(bars.map((b, i) => Math.max(Math.abs(b.high - c[i - 1]), Math.abs(b.low - c[i - 1]))))
      break
    case 'returnDeviation': {
      const changes = change(c).map((v, i) => ratio(v, c[i - 1]))
      plot(spread(changes, mean(changes, n), n).map((v) => 100 * v * Math.sqrt(factor)))
      break
    }
    case 'moneyFlow':
    case 'tradeVolume':
      plot(volumeFlow(id, c, volume()))
      break
    case 'volumeAcc':
      plot(volume().map((v, i) => v * (c[i] - (bars[i].high + bars[i].low) / 2)))
      break
    case 'modifiedObv': {
      const x = ema(source('obv')[0], n)
      plot(x, 'OBVM')
      plot(ema(x, factor), 'Signal', amber)
      break
    }
    case 'vpn': {
      const typical = bars.map((b) => (b.high + b.low + b.close) / 3)
      const atr = mean(trueRanges(bars), n, 1 / n)
      const v = volume()
      const signed = change(typical).map((d, i) => {
        if (!Number.isFinite(atr[i]) || !Number.isFinite(v[i])) return NaN
        return Math.abs(d) >= 0.1 * atr[i] ? v[i] * Math.sign(d) : 0
      })
      const total = mean(v, n)
      const vpn = ema(
        mean(signed, n).map((x, i) => 100 * ratio(x, total[i])),
        3,
      )
      plot(vpn, 'VPN')
      plot(mean(vpn, 15), 'SMA', amber)
      break
    }
  }
}
