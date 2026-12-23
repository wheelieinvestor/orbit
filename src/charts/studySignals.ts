import {
  amber,
  aqua,
  blue,
  flow,
  green,
  momentum,
  overlay,
  pink,
  violet,
  volatility,
} from './studyCatalog.ts'
import type { Entry } from './indicators.ts'

const slow = (length: number) =>
  ({ factor: length, factorLabel: 'Slow period', secondary: 'slow' }) as const
const length = (period: number, label: string) =>
  ({ factor: period, factorLabel: label, secondary: 'length' }) as const
const level = (value: number, label: string) =>
  ({ factor: value, factorLabel: label, secondary: 'level' }) as const
const cross = (
  name: string,
  short: string,
  period: number,
  note: string,
  extra: Partial<Entry> = {},
): Entry => ({
  ...momentum(name + ' crossover', short + ' ×', period, green, [-1, 0, 1], note),
  event: true,
  ...extra,
})
const macd = (name: string, short: string): Entry => ({
  ...momentum(
    name,
    short,
    12,
    blue,
    [0],
    'Fast and slow EMA periods with a nine-bar exponential signal.',
  ),
  ...slow(26),
})
export const signalStudies = {
  ultimateSmoother: overlay('Ultimate smoother filter', 'US', 20, green, {
    note: 'Close with a two-pole high-pass response removed. First three bars use their closes.',
  }),
  ultimateBands: overlay('Ultimate bands', 'UB', 20, pink, {
    factor: 1,
    factorLabel: 'Error multiple',
    note: 'Ultimate smoother ± root mean square of close minus smoother.',
  }),
  ultimateChannels: overlay('Ultimate channels', 'UC', 20, blue, {
    factor: 1,
    factorLabel: 'Range multiple',
    note: 'Ultimate smoother of close ± smoothed true range. Both use the same period.',
  }),
  slowRsi: {
    ...momentum(
      'Slow RSI',
      'Slow RSI',
      14,
      violet,
      [20, 50, 80],
      'Wilder gain and loss strength of close minus its exponential average.',
    ),
    ...length(6, 'EMA period'),
  },
  slowVsi: {
    ...flow(
      'Slow volume strength index',
      'SVSI',
      14,
      green,
      [20, 50, 80],
      'Wilder strength of volume signed by close relative to its exponential average.',
    ),
    ...length(6, 'EMA period'),
  },
  gapMomentum: {
    ...momentum(
      'Gap momentum',
      'Gap',
      20,
      amber,
      [1],
      'Sum of upward opening gaps divided by total downward gap size. Simple signal average. A gap uses open and the prior close.',
    ),
    ...length(5, 'Signal period'),
  },
  impulse: {
    ...momentum(
      'Impulse',
      'Impulse',
      13,
      green,
      [-1, 0, 1],
      'EMA and 12 / 26 / 9 MACD histogram rising together score +1. Both falling score −1. Mixed readings score 0.',
    ),
    event: true,
  },
  displacedClose: overlay('Displaced close', 'Past close', 3, aqua, {
    note: 'Close shown this many bars later. No backward shift.',
  }),
  displacedSma: overlay('Displaced SMA', 'DMA', 20, amber, {
    ...length(3, 'Forward shift'),
    note: 'Completed simple average shown on a later bar. No shortened windows.',
  }),
  hann: overlay('FIR Hann', 'Hann', 10, green, {
    note: 'Normalized raised-cosine weights over closing prices.',
  }),
  hamming: overlay('FIR Hamming', 'Hamming', 10, blue, {
    note: 'Symmetric sine weights from 10° to 170° with a 10° pedestal.',
  }),
  highestClose: overlay('Look up highest', 'High close', 14, green, {
    note: 'Close of the most recent bar with the highest high in the rolling window.',
  }),
  lowestClose: overlay('Look up lowest', 'Low close', 14, pink, {
    note: 'Close of the most recent bar with the lowest low in the rolling window.',
  }),
  errorBands: overlay('Standard error bands', 'SE bands', 20, aqua, {
    factor: 2,
    factorLabel: 'Error multiple',
    note: 'Three-bar simple averages of the regression endpoint and its residual error.',
  }),
  dmiReversal: cross(
    'DMI stochastic',
    'DMI',
    14,
    'DMI stochastic extreme crosses its three-bar SMA. Uses a ten-bar range. Display only.',
  ),
  hannDiff: {
    ...momentum(
      'Hann moving average difference',
      'MADH',
      8,
      green,
      [0],
      'Hann average difference in percent. Slow length equals fast length plus half the cycle.',
    ),
    ...length(10, 'Half cycle (bars)'),
  },
  priceAction: momentum(
    'Price action indicator',
    'PAI',
    0,
    amber,
    [0],
    'Half the sum of close minus open, close minus low and close minus high.',
  ),
  standardError: volatility('Standard error', 'SE', 12, blue, {
    note: 'Root mean square distance from a straight line fitted to this window of closes.',
  }),
  rangeVolume: flow(
    'True range specified volume',
    'TRsV',
    0,
    amber,
    [],
    'Reported volume divided by true range. Zero range leaves a gap.',
  ),
  pressureVolume: flow(
    'Accumulation / distribution pressure volume',
    'ADPV',
    0,
    aqua,
    [],
    'Cumulative signed candle body divided by range times volume. Flat bars add zero.',
  ),
  bodyChaikin: {
    ...flow(
      'Chaikin oscillator (open / close)',
      'Chaikin OC',
      3,
      blue,
      [0],
      'Fast minus slow EMA of pressure volume. Uses close minus open in each bar.',
    ),
    ...slow(10),
  },
  emaPair: overlay('Moving average two lines', 'EMA pair', 9, blue, {
    ...slow(21),
    note: 'Fast and slow exponential averages of closes.',
  }),
  legacyEma: overlay('Legacy EMA', 'Legacy', 20, amber, {
    note: 'Exponential average seeded at the first close instead of the first window mean.',
  }),
  displacedEma: overlay('Displaced EMA', 'Shift EMA', 20, pink, {
    ...length(3, 'Forward shift'),
    note: 'Shows a completed exponential average on a later bar. Positive shifts only.',
  }),
  averageBands: overlay('Moving average bands', 'MA bands', 10, blue, {
    ...slow(20),
    note: 'Two simple averages. Slow line ± one root mean square of their difference over the slow period.',
  }),
  hiLoActivator: overlay('High low activator', 'HiLo Act', 5, aqua, {
    note: 'Switches to the opposite high or low simple average after an outside close. Waits for the first break.',
  }),
  reverseRsi: overlay('Reverse engineering RSI', 'RSI level', 14, violet, {
    ...level(70, 'Target RSI'),
    note: 'Close required on this bar to reach the selected Wilder RSI, using the prior state.',
  }),
  reverseMacd: overlay('Reverse engineering MACD', 'MACD levels', 12, aqua, {
    ...slow(26),
    note: 'Current close required to hold MACD, reach zero or match its signal. Includes a nine-bar EMA of the hold price.',
  }),
  maCross: cross('Moving average', 'EMA', 9, 'Fast EMA crosses the slow EMA.', slow(21)),
  priceCross: cross('Price average', 'Price', 20, 'Close crosses its exponential average.'),
  bandsCross: cross(
    'Bollinger Bands',
    'BB',
    20,
    'Close crosses above the lower band or below the upper band.',
    { factor: 2, factorLabel: 'Standard deviations' },
  ),
  sarCross: cross(
    'Parabolic SAR',
    'SAR',
    0,
    'Close crosses the parabolic SAR calculated with 0.02 / 0.20 acceleration.',
  ),
  macdCross: cross(
    'MACD histogram',
    'MACD',
    12,
    'Fast EMA minus slow EMA crosses its nine-bar EMA signal.',
    slow(26),
  ),
  adxCross: cross(
    'ADX',
    'ADX',
    14,
    'ADX crosses the selected trend strength. Direction refers to ADX itself.',
    level(25, 'ADX level'),
  ),
  momentumCross: cross('Momentum', 'Mom', 10, 'Close change crosses zero.'),
  rocCross: cross(
    'Rate of change',
    'ROC',
    12,
    'Percent change crosses zero. Undefined for a zero reference price.',
  ),
  rsiCross: cross(
    'RSI',
    'RSI',
    14,
    'Wilder RSI crosses above the lower level or below its complement.',
    { factor: 30, factorLabel: 'Lower RSI level', secondary: 'lower' },
  ),
  stochCross: cross('Stochastic', 'Stoch', 14, 'Slow %K crosses above 20 or below 80.'),
  mfiCross: cross('Money flow index', 'MFI', 14, 'Money flow index crosses above 20 or below 80.', {
    group: 'Volume',
    volume: true,
  }),
  macdLines: macd('MACD two lines', 'MACD 2'),
  macdHist: macd('MACD histogram', 'MACD Δ'),
  stochMacd: momentum(
    'Stochastic MACD',
    'Stoch MACD',
    45,
    blue,
    [-10, 10],
    '12 / 26 EMA difference as a percent of the rolling high-low range. Nine-bar EMA signal.',
  ),
  ergodic: momentum(
    'Ergodic oscillator',
    'Ergodic',
    25,
    pink,
    [0],
    'True strength minus its seven-bar EMA. Second strength smoothing uses half the period rounded up.',
  ),
  maDiff: {
    ...momentum(
      'Moving average difference',
      'MAD',
      12,
      blue,
      [0],
      'Fast SMA minus slow SMA as a percentage of slow SMA.',
    ),
    ...slow(26),
  },
  fullStoch: {
    ...momentum(
      'Full stochastic',
      'Full K',
      14,
      green,
      [20, 80],
      'Simple slowing of raw %K, then three-bar simple %D. Set slowing to 1 for fast %K.',
    ),
    ...length(3, 'Slowing period'),
  },
  stochDiff: {
    ...momentum(
      'Full stochastic difference',
      'K−D',
      14,
      violet,
      [0],
      'Full %K minus its three-bar simple %D.',
    ),
    ...length(3, 'Slowing period'),
  },
  cciAverage: {
    ...momentum(
      'CCI average',
      'CCI avg',
      20,
      aqua,
      [-100, 100],
      'Simple average of commodity channel index.',
    ),
    ...length(3, 'Average period'),
  },
  heikinDiff: momentum(
    'Heikin Ashi difference',
    'HA Δ',
    5,
    pink,
    [0],
    'Heikin Ashi close minus Heikin Ashi open, with its simple average.',
  ),
  gator: momentum(
    'Gator oscillator',
    'Gator Osc',
    0,
    green,
    [0],
    'Absolute jaw–teeth separation above zero, and negative teeth–lips distance below zero. Uses the Alligator display shifts.',
  ),
  dmiExtreme: {
    ...momentum(
      'DMI stochastic extreme',
      'DMI Stoch',
      14,
      aqua,
      [20, 80],
      'Three-bar sum of DMI oscillator distance above its low, divided by the matching sum of ranges, in percent.',
    ),
    ...length(10, 'Range period'),
  },
  stiffness: momentum(
    'Stiffness',
    'Stiff',
    60,
    green,
    [90],
    'Percent of closes exceeding the 100-bar SMA by more than 0.2 population standard deviations.',
  ),
  percentR: momentum(
    'Percent R (0–100)',
    '%R+',
    14,
    blue,
    [20, 80],
    'Position of the close in the high-low range. Williams %R uses the negative scale.',
  ),
  momentumDiff: {
    ...momentum(
      'Momentum percent difference',
      'Mom % Δ',
      5,
      amber,
      [0],
      'Percent momentum of the closing SMA minus its three-bar simple average.',
    ),
    ...length(10, 'Momentum lag'),
  },
  sentiment: {
    ...momentum(
      'Sentiment zone oscillator',
      'SZO',
      14,
      violet,
      [0],
      'Triple exponential average of up-minus-down bar percentage. Zones use 20% and 80% of its rolling range.',
    ),
    ...slow(50),
  },
  hlVolatility: volatility('High low volatility', 'HL Vol', 14, aqua, {
    note: 'Exponential average of rolling high-low range as a percent of the EMA of close.',
  }),
  averageWidth: volatility('Moving average band width', 'MA width', 10, amber, {
    ...slow(20),
    note: 'Absolute width of moving average bands and its minimum over the slow period.',
  }),
  modifiedTr: volatility('Modified true range', 'MTR', 0, blue, {
    note: 'Greater absolute distance from prior close to current high or low. Distance plot only.',
  }),
  returnDeviation: volatility('Volatility standard deviation', 'Return σ', 20, green, {
    ...length(20, 'Horizon in bars'),
    note: 'Population deviation of one-bar simple returns in percent, scaled by the square root of horizon. Use 252 on daily bars for a trading year.',
  }),
  moneyFlow: flow(
    'Money flow',
    'MF',
    0,
    aqua,
    [],
    'Cumulative volume times close signed by the change in close. Unchanged prices add zero.',
  ),
  volumeAcc: flow(
    'Volume accumulation',
    'VA',
    0,
    green,
    [0],
    'Reported volume × (close − high-low midpoint).',
  ),
  modifiedObv: {
    ...flow(
      'Modified on-balance volume',
      'OBVM',
      7,
      blue,
      [],
      'EMA of cumulative on-balance volume with a slower EMA signal.',
    ),
    ...slow(14),
  },
  vpn: flow(
    'Volume positive negative',
    'VPN',
    30,
    green,
    [-10, 10],
    'Volume signed by typical-price moves of at least 0.1 Wilder ATR, as a percent of total volume. Three-bar EMA and 15-bar simple signal.',
  ),
  tradeVolume: flow(
    'Trade volume index',
    'TVI',
    0,
    pink,
    [],
    'Zero minimum movement. Unchanged closes carry the last direction. No directional volume before the first change.',
  ),
} satisfies Record<string, Entry>

export type SignalId = keyof typeof signalStudies
export function isSignal(id: string): id is SignalId {
  return Object.hasOwn(signalStudies, id)
}
