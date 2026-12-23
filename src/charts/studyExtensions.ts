import type { Entry } from './indicators.ts'
import {
  aqua,
  amber,
  blue,
  green,
  pink,
  violet,
  overlay,
  momentum,
  volatility,
  flow,
} from './studyCatalog.ts'

const count = (factor: number, factorLabel: string) =>
  ({ factor, factorLabel, secondary: 'length' }) as const
const swing = { factor: 10, factorLabel: 'Limit move' }
const fit = 'Each bar uses its own trailing close fit. '
const projected =
  'A second regression uses the integer square root of the period, with at least two points. '
const gate = 'For daily bars. Other intervals use their own bars. '
const filtering = 'A one means the price and range screen passes, zero means it does not. '
const klingerNote =
  '34 and 55 bar EMAs of signed volume force. Equal typical prices retain direction. Period controls the signal EMA.'
export const additionalStudies = {
  adaptiveEma: overlay('Adaptive EMA', 'AEMA', 30, aqua, {
    ...count(30, 'High-low period'),
    note: 'An EMA gives greater weight to closes at either end of the recent high-low range.',
  }),
  variableMa: overlay('Variable moving average', 'VMA', 14, green, {
    note: 'Chande VIDYA. The absolute momentum imbalance scales the EMA coefficient.',
  }),
  midRangeMa: overlay('Middle high low MA', 'MHL', 20, pink, {
    ...count(10, 'High-low period'),
    note: 'Equal-length simple averages of the close and the midpoint of the trailing high-low range.',
  }),
  linearAdjEma: overlay('Linear regression adjusted EMA', 'LR EMA', 50, amber, {
    factor: 3,
    factorLabel: 'Adjustment',
    note: 'The EMA weight increases with the relative distance from a fitted line. Fit, range and EMA use one period.',
  }),
  trAdjEma: overlay('True range adjusted EMA', 'TR EMA', 40, violet, {
    factor: 10,
    factorLabel: 'Adjustment',
    note: 'Recent true range controls the EMA weight. The high-low window uses the same period.',
  }),
  scaledMa: overlay('Deviation scaled moving average', 'DSMA', 40, blue, {
    note: 'The RMS-normalized output of a half-period Super Smoother adjusts the average. Weight is capped at one.',
  }),
  regChannel: overlay('Linear regression channel', 'LR channel', 50, amber, {
    ...count(100, 'Width %'),
    note:
      fit +
      'Width is a percentage of the largest absolute residual. Choose 50 for half or 100 for full width.',
  }),
  devChannel: overlay('Standard deviation channel', 'SD channel', 50, aqua, {
    factor: 2,
    factorLabel: 'Deviations',
    note: fit + 'Width uses the population standard deviation of closes.',
  }),
  errorChannel: overlay('Standard error channel', 'SE channel', 50, pink, {
    factor: 2,
    factorLabel: 'Standard errors',
    note: fit + 'Width uses the root mean square of fit residuals. No three-bar smoothing.',
  }),
  projectionBands: overlay('Projection bands', 'Projection', 14, green, {
    note: 'Project the highs and lows to the current bar along the fitted close slope. The two outer values define the bands.',
  }),
  leavitt: overlay('Leavitt convolution', 'Leavitt', 61, blue, {
    note: 'Regresses one-step price estimates to project one step again. ' + projected,
  }),
  regDirection: momentum(
    'Linear regression reversal',
    'LR direction',
    20,
    green,
    [-1, 1],
    'A non-decreasing trailing regression endpoint shows +1. A decrease shows −1.',
  ),
  leavittSlope: momentum(
    'Leavitt convolution slope',
    'LC slope',
    61,
    blue,
    [0],
    'Slope of one-step price estimates. ' + projected,
  ),
  leavittAccel: momentum(
    'Leavitt convolution acceleration',
    'LC accel',
    61,
    pink,
    [0],
    'Change in the convolution slope over one bar. ' + projected,
  ),
  projectionOsc: momentum(
    'Projection oscillator',
    'PROSC',
    14,
    aqua,
    [20, 80],
    'Position of the close in the projection bands, from 0 to 100. A zero-width window has no reading.',
  ),
  relativeVolatility: {
    ...volatility('Relative volatility index', 'RVI', 10, blue, {
      levels: [50],
      note: 'Dorsey high and low variant. Period sets the deviation window. Each side uses exponential smoothing.',
    }),
    ...count(14, 'Average period'),
  },
  inertia: {
    ...momentum(
      'Inertia',
      'Inertia',
      20,
      amber,
      [50],
      'Least-squares endpoint of the high and low relative volatility index. RVI uses ten-bar deviations.',
    ),
    ...count(14, 'RVI average period'),
  },
  scaledOsc: momentum(
    'Deviation scaled oscillator',
    'DSO',
    40,
    pink,
    [-2, 2],
    'Fisher transform of half the RMS-normalized Super Smoother output inside ±2. Outside this range the raw value remains.',
  ),
  dynamicMomentum: {
    ...momentum(
      'Dynamic momentum index',
      'DYMI',
      5,
      violet,
      [30, 70],
      'Current close deviation relative to its average sets a 3–30 bar RSI window, starting from 14.',
    ),
    ...count(10, 'Deviation average'),
  },
  rocBands: {
    ...momentum(
      'Rate of change with bands',
      'ROC bands',
      12,
      aqua,
      [0],
      'An exponential average of percentage price change with symmetric RMS bands. Change and RMS periods match.',
    ),
    ...count(3, 'EMA period'),
  },
  polarEfficiency: {
    ...momentum(
      'Polarized fractal efficiency',
      'PFE',
      10,
      violet,
      [0],
      'Signed direct distance divided by the traveled path and smoothed with an EMA. Prices use original chart units.',
    ),
    ...count(5, 'EMA period'),
  },
  randomWalk: momentum(
    'Random walk index',
    'RWI',
    14,
    blue,
    [1],
    'Largest upward and downward excursions relative to mean true range times the square root of each length from two through the period.',
  ),
  swingIndex: {
    ...momentum(
      'Swing index',
      'Swing',
      0,
      amber,
      [0],
      'Wilder swing index. Set the assumed limit move in price units. No instrument limit is supplied.',
    ),
    ...swing,
  },
  swingTotal: {
    ...momentum(
      'Accumulation swing index',
      'ASI',
      0,
      aqua,
      [0],
      'Running total of the Wilder swing index from loaded history. Set the assumed limit move in price units.',
    ),
    ...swing,
  },
  rangeCompression: volatility('Range compression (A/D phases)', 'A/D phases', 20, blue, {
    ...count(60, 'Range factor %'),
    note: 'Compare the rolling high-low range and Wilder ATR with their own values one period ago, in percent. Values below the factor indicate compression.',
  }),
  adxBreakoutFilter: {
    ...momentum(
      'ADX breakouts filter',
      'ADX gate',
      15,
      green,
      [0, 1],
      gate + filtering + 'High and low must stay between $20 and $70. This is the setup filter only.',
    ),
    factor: 5,
    factorLabel: 'Minimum range',
  },
  atrSmaFilter: {
    ...flow(
      'ATR high SMA breakouts filter',
      'ATR gate',
      90,
      blue,
      [0, 1],
      gate +
        filtering +
        'Prices must stay between $15 and $70 and current reported volume must reach one million.',
    ),
    factor: 5,
    factorLabel: 'Minimum range',
  },
  channelFilter: momentum(
    'Simple trend channel filter',
    'Trend gate',
    0,
    aqua,
    [-3, 0, 3],
    'Signed strength. Compare price with SMA 50, then SMA 20 with 50, then 50 with 200. This chart checks only its own symbol.',
  ),
  fourPercent: momentum(
    'Four percent model',
    '4% model',
    0,
    violet,
    [-1, 0, 1],
    'Weekly convention applied to the selected bars. A one-bar change of at least 4% sets the direction until the opposite threshold.',
  ),
  klinger: flow('Klinger oscillator', 'KVO', 13, blue, [0], klingerNote),
  klingerDiff: flow(
    'Klinger histogram',
    'KVO diff',
    13,
    green,
    [0],
    'Oscillator minus signal. ' + klingerNote,
  ),
  moneyFlowOsc: flow(
    'Money flow oscillator',
    'MFO',
    20,
    aqua,
    [0],
    'Volume-weighted pressure of consecutive high-low ranges. Full gaps count as ±1. Missing volume leaves a gap.',
  ),
  volumeFlow: {
    ...flow(
      'Volume flow indicator',
      'VFI',
      50,
      pink,
      [0],
      'Directed capped volume with a 30-bar typical-price volatility cutoff, previous 50-bar volume average and three-bar EMA.',
    ),
    factor: 2.5,
    factorLabel: 'Volume cap',
  },
} satisfies Record<string, Entry>
export type AdditionalId = keyof typeof additionalStudies
export const isAdditional = (id: string): id is AdditionalId => Object.hasOwn(additionalStudies, id)
