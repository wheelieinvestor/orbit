import type { Bar } from '../../shared/model.ts'
import type { additions } from './studyEntries.ts'
import { aqua, blue, amber, green, pink, red, violet } from './studyCatalog.ts'
import {
  mean,
  ratio,
  extrema,
  spread,
  strength,
  directional,
  trueRanges,
  type Num,
} from './indicatorMath.ts'
import { oneStep, rankWindow, sessionLevels, superSmoother, trailingStop } from './studyWindows.ts'

type Plot = (values: Num, label?: string, color?: string) => void
const ema = (x: Num, n: number) => mean(x, n, 2 / (n + 1))
const minus = (x: Num, y: Num) => x.map((v, i) => v - y[i])
const change = (x: Num, n = 1) => x.map((v, i) => v - x[i - n])
const rate = (x: Num, n: number) => x.map((v, i) => 100 * ratio(v - x[i - n], x[i - n]))
const averageDifference = (x: Num, a: number, b: number) => minus(mean(x, a), mean(x, b))
const doubleEma = (x: Num) => ema(ema(x, 3), 3)

export function calculateAdditions(
  id: keyof typeof additions,
  bars: readonly Bar[],
  c: Num,
  h: Num,
  l: Num,
  n: number,
  factor: number,
  plot: Plot,
  starts?: ReadonlySet<number>,
) {
  const midpoints = () => h.map((v, i) => (v + l[i]) / 2)
  const volumes = () => bars.map((b) => b.volume ?? NaN)
  const bodies = () => bars.map((b) => b.close - b.open)
  const range = () => minus(h, l)
  function signal(values: Num, label: string, average: Num, difference = false) {
    plot(values, label)
    plot(average, 'Signal', amber)
    if (difference) plot(minus(values, average), 'Diff', violet)
  }
  function bands(mid: Num, offset: Num) {
    plot(
      mid.map((v, i) => v + factor * offset[i]),
      'Upper',
    )
    plot(mid, 'Mid', blue)
    plot(
      mid.map((v, i) => v - factor * offset[i]),
      'Lower',
    )
  }
  switch (id) {
    case 'dailyOpen':
    case 'dailyHighLow':
    case 'dailySma':
    case 'camarilla': {
      const s = sessionLevels(bars, starts, n)
      if (id === 'dailyOpen') plot(s.open)
      else if (id === 'dailyHighLow') {
        plot(s.high, 'High')
        plot(s.low, 'Low', red)
      } else if (id === 'dailySma') plot(s.dailyAverage)
      else {
        const resistance = [pink, '#ffc087', '#ff916c', red],
          support = [aqua, '#7fc9a5', '#78d760', green]
        for (const [i, divisor] of [12, 6, 4, 2].entries()) {
          const level = (sign: number) =>
            s.priorClose.map((v, k) => v + (sign * s.priorRange[k] * 1.1) / divisor)
          plot(level(1), 'R' + (i + 1), resistance[i])
          plot(level(-1), 'S' + (i + 1), support[i])
        }
      }
      break
    }
    case 'atrTrail':
      plot(trailingStop(c, mean(trueRanges(bars), n, 1 / n), factor))
      break
    case 'accelerationBands': {
      const width = h.map((v, i) => ratio(4 * (v - l[i]), v + l[i]))
      plot(
        mean(
          h.map((v, i) => v * (1 + width[i])),
          n,
        ),
        'Upper',
      )
      plot(mean(c, n), 'Mid', amber)
      plot(
        mean(
          l.map((v, i) => v * (1 - width[i])),
          n,
        ),
        'Lower',
      )
      break
    }
    case 'envelope': {
      const mid = mean(c, n)
      bands(
        mid,
        mid.map((v) => v / 100),
      )
      break
    }
    case 'starc':
      bands(mean(c, n), mean(trueRanges(bars), 15, 1 / 15))
      break
    case 'emaRibbon':
      for (const [i, color] of [
        blue,
        '#6ccfea',
        aqua,
        green,
        '#e0d36f',
        amber,
        '#ff9768',
        red,
      ].entries()) {
        const length = n * (i + 1)
        plot(ema(c, length), 'E' + length, color)
      }
      break
    case 'rainbow': {
      const result = c.map(() => 0)
      let layer = c
      for (let k = 0; k < 10; k++) {
        layer = mean(layer, n)
        const weight = Math.max(5 - k, 1) / 20
        for (let i = 0; i < c.length; i++) result[i] += layer[i] * weight
      }
      plot(result)
      break
    }
    case 'triangular':
      plot(mean(mean(c, Math.ceil(n / 2)), Math.floor(n / 2) + 1))
      break
    case 'medianAverage':
      plot(rankWindow(c, n, 'median'))
      break
    case 'superSmoother':
      plot(superSmoother(c, n))
      break
    case 'alligator': {
      const x = midpoints()
      const displaced = (length: number, lag: number) => {
        const avg = mean(x, length, 1 / length)
        return x.map((_, i) => avg[i - lag] ?? NaN)
      }
      plot(displaced(13, 8), 'Jaw')
      plot(displaced(8, 5), 'Teeth', red)
      plot(displaced(5, 3), 'Lips', green)
      break
    }
    case 'forecast':
      plot(oneStep(c, n))
      break
    case 'medianPrice':
      plot(midpoints())
      break
    case 'typicalPrice':
    case 'weightedClose': {
      const weight = id === 'typicalPrice' ? 1 : 2
      const x = c.map((v, i) => (h[i] + l[i] + weight * v) / (2 + weight))
      plot(x, weight === 1 ? 'HLC3' : 'WCL')
      plot(mean(x, n), 'SMA', blue)
      break
    }
    case 'adxr':
    case 'dmiOsc': {
      const { pos, neg, adx } = directional(bars, n)
      plot(id === 'adxr' ? adx.map((v, i) => (v + adx[i - n]) / 2) : minus(pos, neg))
      break
    }
    case 'aroonOsc': {
      const up = extrema(h, n + 1, 1, true)
      const down = extrema(l, n + 1, -1, true)
      plot(down.map((v, i) => (100 * (v - up[i])) / n))
      break
    }
    case 'acceleration': {
      const ao = averageDifference(midpoints(), 5, 34)
      plot(minus(ao, mean(ao, 5)))
      break
    }
    case 'power': {
      const x = bodies().map((v, i) => ratio(v, h[i] - l[i]))
      plot(x, 'BOP')
      plot(mean(x, n), 'SMA', blue)
      break
    }
    case 'clv':
      plot(c.map((v, i) => ratio(2 * v - h[i] - l[i], h[i] - l[i])))
      break
    case 'correlationTrend': {
      const sd = spread(c, mean(c, n), n)
      const timeSd = Math.sqrt((n * n - 1) / 12)
      plot(
        sd.map((v, i) => {
          if (!Number.isFinite(v) || v === 0) return NaN
          let cross = 0
          for (let k = 0; k < n; k++) cross += (c[i - k] - c[i]) * ((n - 1) / 2 - k)
          return Math.max(-1, Math.min(1, cross / (n * timeSd * v)))
        }),
      )
      break
    }
    case 'disparity': {
      const avg = ema(c, n)
      plot(c.map((v, i) => 100 * ratio(v - avg[i], avg[i])))
      break
    }
    case 'dss':
    case 'smi':
    case 'slowStoch': {
      const high = extrema(h, n, 1),
        low = extrema(l, n, -1)
      const x = minus(c, low),
        width = minus(high, low)
      if (id === 'slowStoch') {
        const slow = mean(
          x.map((v, i) => 100 * ratio(v, width[i])),
          3,
        )
        plot(slow, '%K')
        plot(mean(slow, 3), '%D', amber)
      } else {
        const distance = doubleEma(id === 'smi' ? x.map((v, i) => 2 * v - width[i]) : x)
        const total = doubleEma(width)
        const values = distance.map((v, i) => 100 * ratio(v, total[i]))
        if (id === 'smi') signal(values, 'SMI', ema(values, 3))
        else plot(values)
      }
      break
    }
    case 'imi':
      plot(strength(bodies(), n, false))
      break
    case 'threeTen': {
      const x = averageDifference(c, 3, 10)
      plot(x, 'Fast')
      plot(mean(x, 16), 'Slow', amber)
      break
    }
    case 'momPct':
      plot(c.map((v, i) => 100 * ratio(v, c[i - n])))
      break
    case 'momSma': {
      const x = change(c, n)
      plot(x, 'Mom')
      plot(mean(x, 5), 'SMA', blue)
      break
    }
    case 'priceOsc':
      plot(averageDifference(c, 12, 26))
      break
    case 'pzo':
    case 'vzo': {
      const x = id === 'pzo' ? c : volumes()
      const signed = x.map((v, i) => {
        if (!i) return NaN
        const d = c[i] - c[i - 1]
        return (id === 'vzo' && d === 0 ? 1 : Math.sign(d)) * v
      })
      // Both EMA seeds must start on the first *comparison*. Including the
      // unsigned opening bar in just one seed can push the ratio beyond ±100.
      const avg = ema(
        x.map((v, i) => (i ? v : NaN)),
        n,
      )
      plot(ema(signed, n).map((v, i) => 100 * ratio(v, avg[i])))
      break
    }
    case 'qstick':
      plot(mean(bodies(), n))
      break
    case 'rmi':
      plot(strength(change(c, 5), n, true))
      break
    case 'schaff': {
      const cycle = (x: Num) => {
        const hi = extrema(x, n, 1),
          lo = extrema(x, n, -1)
        let last = NaN
        return x.map((v, i) => {
          const k = 100 * ratio(v - lo[i], hi[i] - lo[i])
          return (last = Number.isFinite(last) ? (last + k) / 2 : k)
        })
      }
      plot(cycle(cycle(minus(ema(c, 23), ema(c, 50)))))
      break
    }
    case 'spearman': {
      const x = rankWindow(c, n, 'spearman')
      signal(x, 'Rank', mean(x, 3))
      break
    }
    case 'williamsAD': {
      let total = 0
      plot(
        c.map((v, i) => {
          if (!i || v === c[i - 1]) return total
          const base = v > c[i - 1] ? Math.min(l[i], c[i - 1]) : Math.max(h[i], c[i - 1])
          return (total += v - base)
        }),
      )
      break
    }
    case 'pmo': {
      const x = mean(mean(rate(c, 1), 35, 2 / 35), 20, 2 / 20).map((v) => 10 * v)
      signal(x, 'PMO', ema(x, 10))
      break
    }
    case 'forecastOsc': {
      const projection = oneStep(c, n)
      const x = c.map((v, i) => 100 * ratio(v - projection[i - 1], v))
      signal(x, 'Forecast', mean(x, 3))
      break
    }
    case 'vhf': {
      const width = minus(extrema(h, n, 1), extrema(l, n, -1))
      const distance = mean(change(c).map(Math.abs), n)
      plot(width.map((v, i) => ratio(v, distance[i] * n)))
      break
    }
    case 'tr':
      plot(trueRanges(bars))
      break
    case 'aptr': {
      const pct = trueRanges(bars).map(
        (v, i) => 100 * ratio(v, (i ? Math.max(h[i], c[i - 1]) : h[i]) - v / 2),
      )
      plot(mean(pct, n, 1 / n))
      break
    }
    case 'chaikinVol':
      plot(rate(mean(range(), n), n))
      break
    case 'mass': {
      const fast = ema(range(), 9),
        slow = ema(fast, 9)
      plot(
        mean(
          fast.map((v, i) => ratio(v, slow[i])),
          25,
        ).map((v) => 25 * v),
      )
      break
    }
    case 'volumeAvg': {
      const x = volumes()
      plot(x, 'Vol')
      plot(mean(x, n), 'SMA', amber)
      break
    }
    case 'volumeOsc':
      plot(averageDifference(volumes(), 5, 20))
      break
    case 'vroc':
      plot(rate(volumes(), n))
      break
    case 'vwMacd': {
      const v = volumes(),
        cost = v.map((q, i) => q * c[i])
      const vwma = (length: number) => {
        const weight = mean(v, length)
        return mean(cost, length).map((x, i) => ratio(x, weight[i]))
      }
      const macd = minus(vwma(12), vwma(26))
      signal(macd, 'VW MACD', ema(macd, 9), true)
      break
    }
    case 'relativeVolumeSd': {
      const x = volumes(),
        avg = mean(x, n),
        sd = spread(x, avg, n)
      plot(x.map((v, i) => ratio(v - avg[i], sd[i])))
      break
    }
    case 'facilitation':
      plot(volumes().map((v, i) => 100 * ratio(h[i] - l[i], v)))
      break
    case 'priceVolumeRank': {
      const volumeChange = change(volumes())
      plot(
        change(c).map((d, i) => {
          const q = volumeChange[i]
          if (!q || !d) return NaN
          return d > 0 ? (q > 0 ? 1 : 2) : q < 0 ? 3 : 4
        }),
      )
      break
    }
  }
}
