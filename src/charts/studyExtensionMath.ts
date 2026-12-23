import type { Entry } from './indicators.ts'
import type { Bar } from '../../shared/model.ts'
import { mean, extrema, ratio, trueRanges, type Num } from './indicatorMath.ts'
import { amber, pink } from './studyCatalog.ts'
import { additionalStudies, type AdditionalId } from './studyExtensions.ts'
import { regressionWindow } from './studyRegression.ts'
import {
  adaptive,
  bounds,
  diff,
  dynamicMomentum,
  ema,
  klinger,
  moneyFlowOscillator,
  normalizedFilter,
  randomWalk,
  relativeVolatility,
  rms,
  sigma,
  swingIndex,
  volume,
  volumeFlow,
} from './studyMeasures.ts'

type Plot = (values: Num, label?: string, color?: string) => void
const finite = Number.isFinite
export function calculateAdditional(
  id: AdditionalId,
  bars: readonly Bar[],
  c: Num,
  n: number,
  factor: number,
  plot: Plot,
) {
  // Imported selections are range-checked by selections(). Fail closed when
  // this numerical entry point is called directly with an unsafe window.
  const def: Entry = additionalStudies[id]
  if (
    (def.period && (!Number.isInteger(n) || n < 2 || n > 500)) ||
    (def.factor &&
      (!finite(factor) ||
        (def.secondary
          ? !Number.isInteger(factor) || factor < 1 || factor > 500
          : factor < 0.1 || factor > 20)))
  ) {
    plot(c.map(() => NaN))
    return
  }
  const fit = (x: Num, period: number) => regressionWindow(x, period, 'none')
  const channel = (basis: Num, width: Num, scale: number) => {
    plot(
      basis.map((v, i) => v + scale * width[i]),
      'Upper',
    )
    plot(basis, 'Fit', def.color + '99')
    plot(
      basis.map((v, i) => v - scale * width[i]),
      'Lower',
    )
  }
  switch (id) {
    case 'regChannel':
    case 'devChannel':
    case 'errorChannel': {
      const { end, error } = regressionWindow(
        c,
        n,
        id === 'regChannel' ? 'maximum' : id === 'devChannel' ? 'none' : 'rms',
      )
      channel(
        end,
        id === 'devChannel' ? sigma(c, n) : error,
        id === 'regChannel' ? factor / 100 : factor,
      )
      break
    }
    case 'regDirection': {
      const { end } = fit(c, n)
      plot(end.map((v, i) => (finite(v) && finite(end[i - 1]) ? (v >= end[i - 1] ? 1 : -1) : NaN)))
      break
    }
    case 'projectionBands':
    case 'projectionOsc': {
      const { slopes } = fit(c, n)
      const bottom: Num = []
      const top = slopes.map((slope, i) => {
        if (!finite(slope)) {
          bottom.push(NaN)
          return NaN
        }
        let lower = Infinity,
          upper = -Infinity
        for (let j = 0; j < n; j++) {
          lower = Math.min(lower, bars[i - j].low + j * slope)
          upper = Math.max(upper, bars[i - j].high + j * slope)
        }
        bottom.push(lower)
        return upper
      })
      if (id === 'projectionBands') {
        plot(top, 'Upper')
        plot(bottom, 'Lower')
      } else plot(c.map((v, i) => 100 * ratio(v - bottom[i], top[i] - bottom[i])))
      break
    }
    case 'leavitt':
    case 'leavittSlope':
    case 'leavittAccel': {
      const forecast = (x: ReturnType<typeof fit>) => x.end.map((end, i) => end + x.slopes[i])
      const projected = forecast(fit(c, n))
      const second = fit(projected, Math.max(2, Math.floor(Math.sqrt(n))))
      plot(
        id === 'leavitt'
          ? forecast(second)
          : id === 'leavittSlope'
            ? second.slopes
            : diff(second.slopes),
      )
      break
    }
    case 'relativeVolatility':
    case 'inertia': {
      const rvi = relativeVolatility(bars, id === 'inertia' ? 10 : n, factor)
      plot(id === 'inertia' ? fit(rvi, n).end : rvi)
      break
    }
    case 'adaptiveEma':
    case 'midRangeMa': {
      const { high, low } = bounds(bars, factor)
      if (id === 'midRangeMa') {
        plot(mean(c, n), 'Close MA')
        plot(
          mean(
            high.map((v, i) => (v + low[i]) / 2),
            n,
          ),
          'Range MA',
          amber,
        )
      } else {
        const weights = c.map((v, i) => {
          const position =
            high[i] === low[i] ? 0 : Math.abs(v - low[i] - (high[i] - v)) / (high[i] - low[i])
          return (2 * (1 + position)) / (n + 1)
        })
        plot(adaptive(c, n, weights))
      }
      break
    }
    case 'variableMa': {
      const changes = diff(c),
        movement = mean(changes, n),
        distance = mean(changes.map(Math.abs), n)
      const weights = movement.map((v, i) =>
        distance[i] === 0 ? 0 : (2 / (n + 1)) * Math.abs(v / distance[i]),
      )
      plot(adaptive(c, n, weights))
      break
    }
    case 'linearAdjEma':
    case 'trAdjEma': {
      const values =
        id === 'trAdjEma' ? trueRanges(bars) : fit(c, n).end.map((v, i) => Math.abs(c[i] - v))
      const high = extrema(values, n, 1),
        low = extrema(values, n, -1)
      const weights = values.map((v, i) => {
        const adjusted = high[i] === low[i] ? 0 : (v - low[i]) / (high[i] - low[i])
        return ((1 + factor * adjusted) * 2) / (n + 1)
      })
      plot(adaptive(c, n, weights))
      break
    }
    case 'scaledOsc':
    case 'scaledMa': {
      const scaled = normalizedFilter(c, n)
      if (id === 'scaledMa')
        plot(
          adaptive(
            c,
            n,
            scaled.map((x) => (Math.abs(x) * 5) / n),
          ),
        )
      else plot(scaled.map((x) => (Math.abs(x) < 2 ? Math.atanh(x / 2) : x)))
      break
    }
    case 'dynamicMomentum':
      plot(dynamicMomentum(c, n, factor))
      break
    case 'rocBands': {
      const roc = c.map((v, i) => 100 * (ratio(v, c[i - n]) - 1))
      const width = rms(roc, n)
      plot(ema(roc, factor), 'ROC average')
      plot(width, '+RMS', amber)
      plot(
        width.map((v) => -v),
        '−RMS',
        amber,
      )
      break
    }
    case 'polarEfficiency': {
      const path = mean(
        diff(c).map((v) => Math.hypot(v, 1)),
        n,
      )
      plot(
        ema(
          c.map((v, i) => {
            const change = v - c[i - n]
            return Math.sign(change) * 100 * ratio(Math.hypot(change, n), path[i] * n)
          }),
          factor,
        ),
      )
      break
    }
    case 'randomWalk': {
      const { upper, lower } = randomWalk(bars, n)
      plot(upper, 'RWI high')
      plot(lower, 'RWI low', pink)
      break
    }
    case 'swingIndex':
    case 'swingTotal':
      plot(swingIndex(bars, factor, id === 'swingTotal'))
      break
    case 'rangeCompression': {
      const { high, low } = bounds(bars, n)
      const relative = (x: Num) => x.map((v, i) => 100 * ratio(v, x[i - n]))
      const range = relative(high.map((v, i) => v - low[i]))
      const atr = relative(mean(trueRanges(bars), n, 1 / n))
      plot(range, 'Range %')
      plot(atr, 'ATR %', pink)
      plot(
        c.map((_, i) => (finite(range[i]) || finite(atr[i]) ? factor : NaN)),
        'Factor',
        amber,
      )
      break
    }
    case 'adxBreakoutFilter':
    case 'atrSmaFilter': {
      const { high, low } = bounds(bars, n)
      const atr = id === 'atrSmaFilter'
      plot(
        c.map((_, i) => {
          const qty = volume(bars[i])
          if (!finite(high[i]) || !finite(low[i]) || (atr && !finite(qty))) return NaN
          return high[i] <= 70 &&
            low[i] >= (atr ? 15 : 20) &&
            high[i] - low[i] >= factor &&
            (!atr || qty >= 1_000_000)
            ? 1
            : 0
        }),
      )
      break
    }
    case 'channelFilter': {
      const fast = mean(c, 20),
        middle = mean(c, 50),
        slow = mean(c, 200)
      plot(
        c.map((v, i) => {
          const sign = Math.sign(v - middle[i])
          if (sign * (fast[i] - middle[i]) > 0) return sign * (sign * (middle[i] - slow[i]) > 0 ? 3 : 2)
          return sign
        }),
      )
      break
    }
    case 'fourPercent': {
      let direction = 0
      plot(
        c.map((v, i) => {
          const last = c[i - 1]
          if (!(last > 0) || !finite(v)) {
            direction = 0
            return NaN
          }
          if (v >= last * 1.04) direction = 1
          if (v <= last * 0.96) direction = -1
          return direction
        }),
      )
      break
    }
    case 'klinger':
    case 'klingerDiff': {
      const { osc, signal } = klinger(bars, n)
      if (id === 'klingerDiff') plot(osc.map((v, i) => v - signal[i]))
      else {
        plot(osc)
        plot(signal, 'Signal', amber)
      }
      break
    }
    case 'moneyFlowOsc':
      plot(moneyFlowOscillator(bars, n))
      break
    case 'volumeFlow':
      plot(volumeFlow(bars, n, factor))
      break
    default: {
      const missing: never = id
      return missing
    }
  }
}
