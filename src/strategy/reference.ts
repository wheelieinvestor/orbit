import { trueRange, windowed } from './indicators.ts'
import { bounded } from './math.ts'

type Series = Float64Array
interface ReferenceContext {
  columns: Map<string, Series>
  slots: (names: string[], read: (name: string) => void) => void
  source: () => Series
  length: () => number
  value: () => number
  average: () => string
  output: () => string | undefined
  problem: (message: string) => never
}

// A reference selects only the literal outputs implemented here, without
// looking up arbitrary scripts or properties in the browser.
const averages = new Map([
  ['simplemovingavg', { method: 'sma', output: 'sma', length: 9 }],
  ['movavgexponential', { method: 'ema', output: 'avgexp', length: 9 }],
  ['hullmovingavg', { method: 'hull', output: 'hma', length: 20 }],
])
const bandArgs = ['price', 'displace', 'length', 'num_dev_dn', 'num_dev_up', 'averagetype']
const channelArgs = ['displace', 'factor', 'length', 'price', 'averagetype', 'truerangeaveragetype']
const averageArgs = ['price', 'length', 'displace']
export const referencedStudies = new Set([
  ...averages.keys(),
  'bollingerbands',
  'keltnerchannels',
  'momentum',
  'rateofchange',
])

export function referenceStudy(fn: string, ctx: ReferenceContext): Series {
  const average = averages.get(fn)
  const channel = fn === 'keltnerchannels'
  const momentum = fn === 'momentum' || fn === 'rateofchange'
  const args = average
    ? averageArgs
    : channel
      ? channelArgs
      : momentum
        ? fn === 'momentum'
          ? ['length', 'price']
          : ['length', 'colornormlength', 'price']
        : bandArgs
  let data = ctx.columns.get('close')!
  let length = average?.length ?? (momentum ? 14 : 20)
  let lower = -2,
    upper = 2,
    method = 'sma',
    rangeMethod = 'sma'
  ctx.slots(args, (name) => {
    switch (name) {
      case 'length':
        length = ctx.length()
        break
      case 'price':
        data = ctx.source()
        break
      case 'averagetype':
        method = ctx.average()
        break
      case 'truerangeaveragetype':
        rangeMethod = ctx.average()
        break
      case 'displace':
        if (ctx.value() !== 0) ctx.problem('Use a zero displacement and a past offset in brackets.')
        break
      case 'colornormlength':
        // This is a styling parameter. The numeric ROC output does not use it.
        ctx.length()
        break
      default: {
        const value = ctx.value()
        if (!Number.isFinite(value) || Math.abs(value) > 1e6) ctx.problem('Use a finite band factor.')
        if (name === 'factor') {
          if (value < 0) ctx.problem('Use a nonnegative channel factor.')
          lower = -value
          upper = value
        } else if (name === 'num_dev_dn') lower = value
        else upper = value
      }
    }
  })
  const output = ctx.output()
  if (average) {
    if (output !== undefined && output !== average.output) ctx.problem('Unknown moving-average plot.')
    return windowed(average.method, data, length)
  }
  if (momentum) {
    if (output === 'zeroline') return new Float64Array(data.length)
    const diff = fn === 'momentum'
    if (output !== undefined && output !== (diff ? 'momentum' : 'roc'))
      ctx.problem('Unknown momentum plot.')
    return data.map((price, i) => {
      if (i < length) return NaN
      const past = data[i - length]
      return bounded(diff ? price - past : (100 * (price - past)) / past)
    })
  }
  const mid = windowed(method, data, length)
  if (output === undefined || output === (channel ? 'avg' : 'midline')) return mid
  const down = output === (channel ? 'lower_band' : 'lowerband')
  if (!down && output !== (channel ? 'upper_band' : 'upperband'))
    ctx.problem('Unknown channel or band plot.')
  const multiplier = down ? lower : upper
  const width = channel
    ? windowed(
        rangeMethod,
        trueRange(ctx.columns.get('high')!, ctx.columns.get('close')!, ctx.columns.get('low')!),
        length,
      )
    : windowed('stdev', data, length)
  return mid.map((value, i) => bounded(value + multiplier * width[i]))
}
