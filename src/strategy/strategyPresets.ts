import { study } from './script.ts'

// These are editable, first-party expressions written against the public rules.
// Each complete pair tests one side. An unpaired LE/SE/LX is a study, never an
// implied order with an arbitrary exit, fill or position size.
export type Side = 'Long' | 'Short'
type Group = 'Momentum' | 'Moving averages' | 'Breakouts' | 'Patterns' | 'Trend' | 'Reversion'
type Controls = Record<string, number | string>
type Signal = { entry?: string; exit?: string; lines?: string }
export type Preset = {
  title: string
  group: Group
  summary: string
  scope?: string
  controls?: Controls
  setup?: string
  lower?: boolean
  daily?: boolean
  long?: Signal
  short?: Signal
  touch?: string
}
const simple = 'AverageType.SIMPLE',
  exponential = 'AverageType.EXPONENTIAL',
  wilders = 'AverageType.WILDERS'
const fastFirst = 'Assert(fastLength < slowLength, "Fast length must be below slow length");'
const thresholds =
  'Assert(oversold >= 0 and oversold < overbought and overbought <= 100, "Use increasing levels from 0 to 100");'
const zeroCross = { entry: 'osc crosses above 0', exit: 'osc crosses below 0' }
const enterOnRecovery = { entry: 'osc crosses above oversold', exit: 'osc crosses below overbought' }
const upCross = { entry: 'fast crosses above slow', exit: 'fast crosses below slow' }
const upBand = 'low < Lowest(low, exitBars)[1]'
const downBand = 'high > Highest(high, exitBars)[1]'
const keyExit = 'high > Highest(high, priorHighs)[1] and close < close[1]'
const insideLong = 'low > low[1] and high < high[1] and close > open'
const insideShort = 'low > low[1] and high < high[1] and close < open'
const gapLong = 'low > high[1]'
const gapShort = 'high < low[1]'
const triggersOnly = 'Observed levels only. No intrabar fills, market orders or automatic exits.'
const directional = `def upMove = high - high[1];
def dnMove = low[1] - low;
def pos = WildersAverage(if upMove > dnMove and upMove > 0 then upMove else 0, length);
def neg = WildersAverage(if dnMove > upMove and dnMove > 0 then dnMove else 0, length);
def dx = if pos + neg == 0 then 0 else 100 * AbsValue(pos - neg) / (pos + neg);
def adx = WildersAverage(dx, length);`
const trendPair = {
  long: { entry: 'strong and close crosses above baseline', exit: 'close crosses below baseline' },
  short: { entry: 'strong and close crosses below baseline', exit: 'close crosses above baseline' },
}
const trendLogic = `Assert(floorLevel < ceilingLevel, "Trend floor must be below ceiling");
Assert(multiplier > 0, "Multiplier must be positive");
def building = strength > minStrength and strength > multiplier * Lowest(strength, lag);
def strong = building or (strength > floorLevel and strength < ceilingLevel);
plot baseline = MovingAverage(method, close, averageLength);`
const trendControls = {
  length: 14,
  lag: 10,
  averageLength: 20,
  method: simple,
  minStrength: 0.2,
  floorLevel: 0.4,
  ceilingLevel: 1,
  multiplier: 1.5,
}
const trendExtra =
  'Tests the close against its moving average. The trend filter gates entries. Opposite crossings exit without a filter.'
const haBase = `def raw = ohlc4();
rec prior = CompoundValue(1, (prior[1] + raw[1]) / 2, (open + close) / 2);
def ha = (prior + Max(high, prior) + Min(low, prior) + raw) / 4;`
const haCross = {
  entry: 'typical crosses above smoothed and close > open',
  exit: 'typical crosses below smoothed and close < open',
}
const pzo = `${directional}
def osc = 100 * EMA(Sign(price - price[1]) * price, length) / EMA(price, length);
def average = EMA(price, emaLength);`
const pzoControls = { price: 'close', length: 14, emaLength: 60 }
const breakoutScope =
  'Daily bars only. No symbol screener. A new setup replaces the prior level after testing its first breach.'
const remembered = `Assert(offset > 0, "Use a positive breakout offset");
rec level = CompoundValue(1, if IsNaN(armed) then 0 else if armed then high + offset else if high >= level[1] then 0 else level[1], 0);`
const breach =
  'if GetAggregationPeriod() == AggregationPeriod.DAY then level[1] > 0 and high >= level[1] else Double.NaN'

export const strategyPresets: readonly Preset[] = [
  {
    title: 'RSIStrat',
    group: 'Momentum',
    lower: true,
    summary: 'Buy when RSI crosses up through oversold. Sell as it crosses down through overbought.',
    controls: { price: 'close', length: 14, oversold: 30, overbought: 70, method: wilders },
    setup: `${thresholds}
plot osc = RSI(price = price, length = length, averageType = method);
plot bottom = oversold;
plot top = overbought;`,
    long: enterOnRecovery,
  },
  {
    title: 'MACDStrat',
    group: 'Momentum',
    lower: true,
    summary:
      'Use zero crossings of the MACD histogram. An upward cross opens the long side and a downward cross closes it.',
    controls: { fastLength: 12, slowLength: 26, signalLength: 9, method: exponential },
    setup: `${fastFirst}
plot osc = MACD(fastLength, slowLength, signalLength, method).Diff;
osc.SetPaintingStrategy(PaintingStrategy.HISTOGRAM);
plot baseline = 0;`,
    long: zeroCross,
  },
  {
    title: 'MovAvgStrat',
    group: 'Moving averages',
    summary:
      'Trend mode buys on a price cross above the average and sells on a cross below. Reverse mode swaps the two crossings.',
    controls: { price: 'close', length: 20, method: simple, reverse: 'no' },
    setup: 'plot baseline = MovingAverage(method, price, length);',
    long: {
      entry: 'if reverse then price crosses below baseline else price crosses above baseline',
      exit: 'if reverse then price crosses above baseline else price crosses below baseline',
    },
  },
  {
    title: 'MovAvgTwoLinesStrat',
    group: 'Moving averages',
    summary: 'Buy as the fast average crosses above the slow average. Sell on the opposite crossover.',
    controls: { price: 'close', fastLength: 9, slowLength: 21, method: exponential },
    setup: `${fastFirst}
plot fast = MovingAverage(method, price, fastLength);
plot slow = MovingAverage(method, price, slowLength);`,
    long: upCross,
  },
  {
    title: 'GoldenCrossBreakouts',
    group: 'Breakouts',
    summary:
      'Buy a golden cross of fast and slow averages. Exit on a close crossing below the fast average.',
    controls: { fastLength: 50, slowLength: 200, method: simple },
    setup: `${fastFirst}
plot fast = MovingAverage(method, close, fastLength);
plot slow = MovingAverage(method, close, slowLength);`,
    long: { entry: upCross.entry, exit: 'close crosses below fast' },
  },
  {
    title: 'Donchian',
    group: 'Breakouts',
    summary:
      'Break the prior long channel to enter. The opposite edge of the shorter prior channel exits.',
    scope:
      'ATR factor 0 disables the prior-range filter. Positive factors require the prior true range to be below that multiple of its average. No entry-price stop. An exit vetoes a simultaneous entry.',
    controls: { entryBars: 40, exitBars: 15, atrFactor: 0, atrLength: 14, atrMethod: wilders },
    setup: `Assert(entryBars > exitBars, "Use a longer entry window than exit window");
Assert(atrFactor >= 0, "Use a nonnegative ATR factor");
def span = TrueRange(high, close, low);
def average = MovingAverage(atrMethod, span, atrLength);
def allowed = if atrFactor == 0 then yes else span[1] < atrFactor * average[1];`,
    long: {
      lines: 'plot ceiling = Highest(high, entryBars)[1];\nplot floorPrice = Lowest(low, exitBars)[1];',
      entry: 'allowed and high > ceiling',
      exit: 'low < floorPrice',
    },
    short: {
      lines: 'plot floorPrice = Lowest(low, entryBars)[1];\nplot ceiling = Highest(high, exitBars)[1];',
      entry: 'allowed and low < floorPrice',
      exit: 'high > ceiling',
    },
  },
  {
    title: 'SwingThree',
    group: 'Breakouts',
    summary:
      'Confirm the prior close against an EMA. Enter when the chosen price breaks the high or low average by the tick offset. Exit on a low at or below the low average, or for shorts a high above its high average.',
    scope:
      'The example tick size is 0.01 price units. Set the actual increment for your instrument. Orbit does not fetch tick metadata.',
    controls: { price: 'close', smaLength: 3, emaLength: 50, ticks: 5, tickSize: 0.01 },
    setup: `Assert(ticks >= 0 and ticks % 1 == 0 and tickSize > 0, "Use whole ticks and a positive tick size");
plot upper = Average(high, smaLength);
plot lower = Average(low, smaLength);
plot trend = EMA(close, emaLength);
def offset = ticks * tickSize;`,
    long: { entry: 'close[1] > trend[1] and price > upper + offset', exit: 'low <= lower' },
    short: { entry: 'close[1] < trend[1] and price < lower - offset', exit: 'high > upper' },
  },
  {
    title: 'SimpleMeanReversion',
    group: 'Reversion',
    lower: true,
    summary:
      'Enter a z-score excursion only when the fast and slow averages agree on direction. Exit as the z-score returns through the nearer threshold.',
    controls: {
      price: 'close',
      length: 20,
      fastFactor: 1,
      slowFactor: 10,
      entryLevel: 1,
      exitLevel: 0.5,
    },
    setup: `Assert(fastFactor < slowFactor, "Fast factor must be smaller");
Assert(entryLevel > exitLevel and exitLevel >= 0, "Use an outer entry and an inner exit");
def fast = Average(price, length * fastFactor);
def slow = Average(price, length * slowFactor);
plot z = (price - Average(price, length)) / StDev(price, length);
plot upper = entryLevel;
plot lower = -entryLevel;`,
    long: { entry: 'fast > slow and z crosses below -entryLevel', exit: 'z crosses above -exitLevel' },
    short: { entry: 'fast < slow and z crosses above entryLevel', exit: 'z crosses below exitLevel' },
  },
  {
    title: 'Stochastic',
    group: 'Momentum',
    lower: true,
    summary:
      'Smooth the stochastic %K over the slowing period. Buy the upward oversold cross and sell the downward overbought cross.',
    scope: 'A zero high–low range leaves the oscillator missing.',
    controls: {
      highPrice: 'high',
      lowPrice: 'low',
      lastPrice: 'close',
      kPeriod: 14,
      slowing: 3,
      oversold: 20,
      overbought: 80,
      method: simple,
    },
    setup: `${thresholds}
def bottom = Lowest(lowPrice, kPeriod);
def width = Highest(highPrice, kPeriod) - bottom;
plot osc = MovingAverage(method, 100 * (lastPrice - bottom) / width, slowing);
plot lowLine = oversold;
plot highLine = overbought;`,
    long: enterOnRecovery,
  },
  {
    title: 'VWMABreakouts',
    group: 'Breakouts',
    summary:
      'Buy when the volume-weighted moving average of close crosses above the trend average. Sell on the reverse cross.',
    scope: 'A window with missing or zero total volume leaves VWMA missing.',
    controls: { volumeLength: 50, trendLength: 70, method: simple },
    setup: `plot weighted = Sum(close * volume, volumeLength) / Sum(volume, volumeLength);
plot trend = MovingAverage(method, close, trendLength);`,
    long: { entry: 'weighted crosses above trend', exit: 'weighted crosses below trend' },
  },
  {
    title: 'MiddleHighLowMAStrat',
    group: 'Moving averages',
    summary:
      'Compare a price average with the same average of the rolling high–low midpoint. Buy on a cross above and sell on a cross below.',
    controls: { price: 'close', length: 20, rangeLength: 10, method: simple },
    setup: `def middle = (Highest(high, rangeLength) + Lowest(low, rangeLength)) / 2;
plot average = MovingAverage(method, price, length);
plot center = MovingAverage(method, middle, length);`,
    long: { entry: 'average crosses above center', exit: 'average crosses below center' },
  },
  {
    title: 'PMOStrat',
    group: 'Momentum',
    lower: true,
    summary:
      'Compare double-smoothed one-bar percentage momentum with its signal EMA. Buy the upward cross and sell the downward cross.',
    scope:
      'Orbit uses its standard exponential moving average and available history for each smoothing stage.',
    controls: { price: 'close', firstLength: 35, secondLength: 20, signalLength: 10 },
    setup: `def change = 100 * (price / price[1] - 1);
plot osc = EMA(EMA(change, firstLength), secondLength);
plot signal = EMA(osc, signalLength);`,
    long: { entry: 'osc crosses above signal', exit: 'osc crosses below signal' },
  },
  {
    title: 'TrendFollowingStrat',
    group: 'Trend',
    summary:
      'Enter on a close crossing the entry percentage beyond its moving average. Exit on the opposite percentage crossover.',
    controls: { length: 20, method: simple, entryPercent: 3, exitPercent: 4 },
    setup: `Assert(entryPercent > 0 and entryPercent < 100 and exitPercent > 0 and exitPercent < 100, "Use positive percentages below 100");
plot baseline = MovingAverage(method, close, length);
def distance = 100 * (close / baseline - 1);`,
    long: { entry: 'distance crosses above entryPercent', exit: 'distance crosses below -exitPercent' },
    short: { entry: 'distance crosses below -entryPercent', exit: 'distance crosses above exitPercent' },
  },
  {
    title: 'GapMomentumSystem',
    group: 'Momentum',
    lower: true,
    summary:
      'Buy as the average ratio of total opening gains to total opening losses increases. Sell as it declines.',
    scope:
      'Complete windows only. A gap uses the open and the previous close. No loss in the window means the ratio is missing.',
    controls: { length: 14, signalLength: 5 },
    setup: `def gap = open - close[1];
def ratio = Sum(Max(gap, 0), length) / Sum(Max(-gap, 0), length);
plot signal = Average(ratio, signalLength);`,
    long: { entry: 'signal > signal[1]', exit: 'signal < signal[1]' },
  },
  {
    title: 'SimpleROCStrat',
    group: 'Momentum',
    lower: true,
    summary:
      'Smooth a four-bar sum of two-bar momentum. Buy as its percentage rate of change crosses above zero. Exit when the smoothed signal crosses below zero.',
    scope: 'Plain mode only. No FM demodulator. Rate of change is missing for a zero denominator.',
    controls: { signalLength: 5, rocLength: 3 },
    setup: `plot signal = Average(Sum(close - close[2], 4), signalLength);
plot change = 100 * (signal / signal[rocLength] - 1);
plot baseline = 0;`,
    long: { entry: 'change crosses above 0', exit: 'signal crosses below 0' },
  },
  {
    title: 'Halloween',
    group: 'Trend',
    summary:
      'Buy on the first qualifying October bar above the simple average. Exit on the first May bar.',
    scope:
      'Month changes use observed bars. If the sample starts in October, wait for a complete October boundary.',
    controls: { price: 'close', length: 20 },
    setup: `plot baseline = Average(price, length);
def ready = price > baseline;
rec used = CompoundValue(1, if GetMonth() != 10 then 0 else if IsNaN(ready) then used[1] else if ready then 1 else used[1], if GetMonth() == 10 then 1 else 0);`,
    long: { entry: 'used and !used[1]', exit: 'GetMonth() == 5 and GetMonth()[1] != 5' },
  },
  {
    title: 'ERTrend',
    group: 'Trend',
    summary: 'Efficiency ratio measures net movement against the sum of absolute changes. ' + trendExtra,
    scope: 'The filter uses a simple average of the ratio. Set smoothing to 1 for the raw ratio.',
    controls: { ...trendControls, smoothing: 1 },
    setup: `def ratio = AbsValue(close - close[length]) / Sum(AbsValue(close - close[1]), length);
def strength = Average(ratio, smoothing);
${trendLogic}`,
    ...trendPair,
  },
  {
    title: 'VHFTrend',
    group: 'Trend',
    summary:
      'Vertical horizontal filter compares the high–low range with the sum of absolute close changes. ' +
      trendExtra,
    controls: trendControls,
    setup: `def strength = (Highest(high, length) - Lowest(low, length)) / Sum(AbsValue(close - close[1]), length);
${trendLogic}`,
    ...trendPair,
  },
  {
    title: 'ADXTrend',
    group: 'Trend',
    summary: 'Use Wilder-smoothed directional movement to measure trend strength. ' + trendExtra,
    scope:
      'Directional movement uses the larger positive move. A tie contributes zero. The shared true range denominator cancels in DX.',
    controls: { ...trendControls, minStrength: 20, floorLevel: 25, ceilingLevel: 60 },
    setup: `${directional}
def strength = adx;
${trendLogic}`,
    ...trendPair,
  },
  {
    title: 'R2Trend',
    group: 'Trend',
    summary:
      'Check for increasing R² within the selected strength range and a directional regression slope. ' +
      trendExtra,
    scope: 'Slope is measured in price units per bar. A flat price window has undefined correlation.',
    controls: {
      length: 14,
      smoothing: 1,
      lag: 1,
      averageLength: 20,
      method: simple,
      minimum: 0.42,
      maximum: 1,
      criticalSlope: 0.1,
    },
    setup: `Assert(length > 1, "Regression needs two bars");
Assert(0 <= minimum and minimum < maximum and maximum <= 1, "Use increasing R squared bounds from 0 to 1");
Assert(criticalSlope >= 0, "Use a nonnegative minimum slope");
def x = BarNumber();
def strength = Average(Sqr(Correlation(close, x, length)), smoothing);
def rising = strength > strength[lag] and strength > minimum and strength < maximum;
def slope = Covariance(close, x, length) / Covariance(x, x, length);
plot baseline = MovingAverage(method, close, averageLength);`,
    long: {
      entry: 'rising and slope > criticalSlope and close crosses above baseline',
      exit: trendPair.long.exit,
    },
    short: {
      entry: 'rising and slope < -criticalSlope and close crosses below baseline',
      exit: trendPair.short.exit,
    },
  },
  {
    title: 'SVEHaTypCross',
    group: 'Moving averages',
    summary:
      'Compare the EMA of typical price with the EMA of a Heikin Ashi average. Buy the upward cross on a bullish candle and sell the downward cross on a bearish candle.',
    scope:
      'The first Heikin Ashi open uses the body midpoint. Candle direction uses original open and close. Signal rules only, without trend paint.',
    controls: { typicalLength: 10, haLength: 10 },
    setup: `${haBase}
plot typical = EMA(hlc3(), typicalLength);
plot smoothed = EMA(ha, haLength);`,
    long: haCross,
  },
  {
    title: 'SVESC',
    group: 'Moving averages',
    summary:
      'Use typical versus Heikin Ashi price crossovers confirmed by the candle direction. Also exit when the close passes its own average against the position on a matching candle.',
    scope:
      'Simple averages. Heikin Ashi starts at the body midpoint. Each side closes on the opposing automatic signal without reversing on the same bar.',
    controls: { length: 10, exitLength: 20 },
    setup: `${haBase}
plot typical = Average(hlc3(), length);
plot smoothed = Average(ha, length);
plot baseline = Average(close, exitLength);`,
    long: {
      entry: haCross.entry,
      exit: '(' + haCross.exit + ') or (close < baseline and close < open)',
    },
    short: {
      entry: haCross.exit,
      exit: '(' + haCross.entry + ') or (close > baseline and close > open)',
    },
  },
  {
    title: 'ThreePeriodDivergence',
    group: 'Momentum',
    lower: true,
    summary:
      'Count opposite price and stochastic slopes across three windows. Buy bearish divergence and sell bullish divergence as written in the reference. Exit when all three slope pairs agree.',
    scope:
      'Fast %K mode. Covariance with the bar index gives each slope sign. Equal signs agree. A flat slope cannot start a divergence.',
    controls: { length: 14, near: 5, middle: 9, far: 14, required: 3 },
    setup: `Assert(length >= 5 and length <= 40, "Use 5 to 40 bars for momentum");
Assert(near > 1 and near < middle and middle < far, "Use increasing slope periods");
Assert(required >= 1 and required <= 3 and required % 1 == 0, "Require 1 to 3 divergences");
def x = BarNumber();
def bottom = Lowest(low, length);
plot osc = 100 * (close - bottom) / (Highest(high, length) - bottom);
def a = Sign(Covariance(close,x,near)) - Sign(Covariance(osc,x,near));
def b = Sign(Covariance(close,x,middle)) - Sign(Covariance(osc,x,middle));
def c = Sign(Covariance(close,x,far)) - Sign(Covariance(osc,x,far));`,
    long: { entry: '(a == 2) + (b == 2) + (c == 2) >= required', exit: 'a == 0 and b == 0 and c == 0' },
    short: {
      entry: '(a == -2) + (b == -2) + (c == -2) >= required',
      exit: 'a == 0 and b == 0 and c == 0',
    },
  },
  {
    title: 'SentimentZone',
    group: 'Momentum',
    lower: true,
    summary:
      'Smooth the net up-bar count with a triple exponential average. Check the dynamic oversold line and price trend for buys. Sell on the zero or declining +7 cross.',
    scope:
      'Long-side signals only. The dynamic threshold is a percentage of the oscillator range below its recent high.',
    controls: { price: 'close', length: 14, longLength: 60, percent: 95 },
    setup: `Assert(percent >= 0 and percent <= 100, "Use a percentage from 0 to 100");
def count = Sum(Sign(price - price[1]), length);
def firstAvg = EMA(count, length);
def secondAvg = EMA(firstAvg, length);
plot osc = 100 * (3 * firstAvg - 3 * secondAvg + EMA(secondAvg, length)) / length;
plot center = Average(osc, 30);
def peak = Highest(osc, longLength);
plot bottom = peak - percent / 100 * (peak - Lowest(osc, longLength));
def trend = EMA(price, 60);`,
    long: {
      entry:
        '(center crosses above 0 and price > trend) or (osc < bottom and center > center[1] and price > trend) or (osc crosses above bottom and center > 0 and trend > trend[1])',
      exit: 'center crosses below 0 or (osc crosses below 7 and center < center[1])',
    },
  },
  {
    title: 'VPNStrat',
    group: 'Breakouts',
    lower: true,
    summary:
      'Check a positive-negative volume crossover against volume momentum, RSI and a price average. Exit on a VPN cross below its average with a sufficient ATR pullback.',
    scope:
      'The price check uses a simple close average with the same period as the VPN average. Missing volume and zero total volume leave VPN unavailable.',
    controls: {
      length: 30,
      smoothing: 3,
      averageLength: 30,
      rsiLength: 14,
      volumeLength: 20,
      highLength: 20,
      atrLength: 14,
      factor: 0.1,
      critical: 10,
      maxRSI: 90,
      atrCount: 2,
    },
    setup: `Assert(factor > 0 and atrCount > 0, "ATR factors must be positive");
Assert(maxRSI > 0 and maxRSI <= 100, "RSI maximum must be above 0 through 100");
def move = hlc3() - hlc3()[1];
def cutoff = factor * ATR(length);
def flow = if move >= cutoff then volume else if move <= -cutoff then -volume else 0;
plot vpn = EMA(100 * Sum(flow, length) / Sum(volume, length), smoothing);
plot mean = Average(vpn, averageLength);
def activity = Average(volume, volumeLength);`,
    long: {
      entry:
        'vpn crosses above critical and activity > activity[50] and RSI(rsiLength) < maxRSI and close > Average(close, averageLength)',
      exit: 'vpn crosses below mean and close < Highest(close, highLength) - ATR(atrLength) * atrCount',
    },
  },
  {
    title: 'BollingerBandsLE',
    group: 'Reversion',
    summary: 'Long entry when the chosen price crosses up through the lower Bollinger band.',
    controls: { bandPrice: 'close', signalPrice: 'close', length: 20, deviations: 2 },
    setup:
      'Assert(deviations > 0, "Use a positive deviation distance");\ndef boundary = Average(bandPrice, length) - deviations * StDev(bandPrice, length);',
    long: { entry: 'signalPrice crosses above boundary' },
  },
  {
    title: 'BollingerBandsSE',
    group: 'Reversion',
    summary: 'Short entry when the chosen price crosses down through the upper Bollinger band.',
    controls: { bandPrice: 'close', signalPrice: 'close', length: 20, deviations: 2 },
    setup:
      'Assert(deviations > 0, "Use a positive deviation distance");\ndef boundary = Average(bandPrice, length) + deviations * StDev(bandPrice, length);',
    short: { entry: 'signalPrice crosses below boundary' },
  },
  {
    title: 'ConsBarsUpLE',
    group: 'Patterns',
    summary:
      'Long entry after consecutive higher closes. Four comparisons require five prices. Ties break the sequence.',
    controls: { price: 'close', length: 4 },
    long: { entry: 'Sum(price > price[1], length) == length' },
  },
  {
    title: 'ConsBarsDownSE',
    group: 'Patterns',
    summary:
      'Short entry after consecutive lower closes. Four comparisons require five prices. Ties break the sequence.',
    controls: { price: 'close', length: 4 },
    short: { entry: 'Sum(price < price[1], length) == length' },
  },
  {
    title: 'GapUpLE',
    group: 'Patterns',
    summary:
      'Long entry if the entire current bar lies above the previous high. A touch does not count.',
    long: { entry: gapLong },
  },
  {
    title: 'GapDownSE',
    group: 'Patterns',
    summary:
      'Short entry if the entire current bar lies below the previous low. A touch does not count.',
    short: { entry: gapShort },
  },
  {
    title: 'InsideBarLE',
    group: 'Patterns',
    summary:
      'Long entry on a bullish candle with a strictly higher low and lower high than the prior bar.',
    long: { entry: insideLong },
  },
  {
    title: 'InsideBarSE',
    group: 'Patterns',
    summary:
      'Short entry on a bearish candle with a strictly higher low and lower high than the prior bar.',
    short: { entry: insideShort },
  },
  {
    title: 'ThreeBarInsideBarLE',
    group: 'Patterns',
    summary:
      'Four observed bars. A higher close, then a strict inside bar, then a close above the inside close.',
    long: {
      entry: 'close[2] > close[3] and high[1] < high[2] and low[1] > low[2] and close > close[1]',
    },
  },
  {
    title: 'ThreeBarInsideBarSE',
    group: 'Patterns',
    summary:
      'Four observed bars. A lower close, then a strict inside bar, then a close below the inside close.',
    short: {
      entry: 'close[2] < close[3] and high[1] < high[2] and low[1] > low[2] and close < close[1]',
    },
  },
  {
    title: 'KeyRevLE',
    group: 'Reversion',
    summary: 'Long entry on a new low below the prior window with a higher close.',
    controls: { priorLows: 5 },
    long: { entry: 'low < Lowest(low, priorLows)[1] and close > close[1]' },
  },
  {
    title: 'KeyRevLX',
    group: 'Reversion',
    summary: 'Long exit on a new high above the prior window with a lower close.',
    controls: { priorHighs: 5 },
    long: { exit: keyExit },
  },
  {
    title: 'SpectrumBarsLE',
    group: 'Momentum',
    summary: 'Long entry when the current close is higher than the close a selected number of bars ago.',
    controls: { lookback: 10 },
    long: { entry: 'close > close[lookback]' },
  },
  {
    title: 'PriceZoneOscillatorLE',
    group: 'Momentum',
    summary:
      'Long entry on a price zone oscillator cross above −40 or +15, with a preceding zero cross required for +15 in a confirmed uptrend.',
    scope:
      'Tracks a zero crossing since the last nonpositive reading. ADX equal to 18 matches neither regime.',
    controls: pzoControls,
    setup: `${pzo}
rec seen = CompoundValue(1, if IsNaN(osc) then 0 else if osc <= 0 then 1 else seen[1], 0);`,
    long: {
      entry:
        '(adx < 18 or adx > 18 and price > average) and (osc crosses above -40 or osc crosses above 15 and (adx < 18 or seen))',
    },
  },
  {
    title: 'PriceZoneOscillatorSE',
    group: 'Momentum',
    summary:
      'Short entry on a price zone oscillator cross below +40 or −5, with a preceding zero cross required for −5 in a confirmed downtrend.',
    scope:
      'Tracks a zero crossing since the last nonnegative reading. ADX equal to 18 matches neither regime.',
    controls: pzoControls,
    setup: `${pzo}
rec seen = CompoundValue(1, if IsNaN(osc) then 0 else if osc >= 0 then 1 else seen[1], 0);`,
    short: {
      entry:
        '(adx < 18 or adx > 18 and price < average) and (osc crosses below 40 or osc crosses below -5 and (adx < 18 or seen))',
    },
  },
  {
    title: 'ATRHighSMABreakoutsLE',
    daily: true,
    group: 'Breakouts',
    summary:
      'Record a high when ATR reaches its window high above the price trend. Signal when a later high reaches the recorded high plus the offset.',
    scope: breakoutScope + ' Optional volume and wide-range filters are off.',
    controls: { length: 14, averageLength: 100, offset: 0.5 },
    setup: `def range = ATR(length);
def armed = range == Highest(range, length) and close > Average(close, averageLength);
${remembered}`,
    long: { entry: breach },
  },
  {
    title: 'ADXBreakoutsLE',
    daily: true,
    group: 'Breakouts',
    summary:
      'Record the high when ADX crosses above the threshold at a rolling high. Signal when a later high reaches that price plus the offset.',
    scope: breakoutScope,
    controls: { length: 14, highestLength: 15, adxLevel: 40, offset: 0.5 },
    setup: `${directional}
def armed = adx crosses above adxLevel and high == Highest(high, highestLength);
${remembered}`,
    long: { entry: breach },
  },
  {
    title: 'FourDayBreakoutLE',
    daily: true,
    group: 'Breakouts',
    summary:
      'On daily bars, test a prior run of bullish candles with the final close above its average. The next high must reach the pattern high plus the offset.',
    scope:
      'Close-confirmed breakout study. No simulated stop price. A new run ending on the previous bar defines the level.',
    controls: { length: 20, runLength: 4, offset: 0.5 },
    setup: `Assert(offset > 0, "Use a positive offset");
def pattern = Sum(close > open, runLength) == runLength and close > Average(close, length);
def trigger = Highest(high, runLength)[1] + offset;`,
    long: {
      entry:
        'if GetAggregationPeriod() == AggregationPeriod.DAY then pattern[1] and high >= trigger else Double.NaN',
    },
  },
  {
    title: 'MomentumLE',
    group: 'Momentum',
    summary:
      'A positive, rising momentum sets the next bar’s buy trigger one price increment above the high. Show a touch and the higher of the open and trigger.',
    scope: triggersOnly + ' Price scale is the reciprocal increment. Adjust it for the instrument.',
    controls: { price: 'close', length: 12, priceScale: 100 },
    setup: `Assert(priceScale > 0, "Price scale must be positive");
def momentum = price - price[length];
def ready = momentum > 0 and momentum > momentum[1];
def trigger = high[1] + 1 / priceScale;`,
    long: { entry: 'ready[1] and high >= trigger' },
    touch:
      'plot level = if ready[1] then trigger else Double.NaN;\nplot touched = if scan then Max(open, trigger) else Double.NaN;',
  },
  {
    title: 'VoltyExpanCloseLX',
    group: 'Breakouts',
    summary:
      'Compare each low with the previous close minus its ATR offset. On a strict breach, show the lower of the open and trigger.',
    scope: triggersOnly,
    controls: { length: 14, atrCount: 2, method: wilders },
    setup: `Assert(atrCount > 0, "Use a positive ATR count");
def trigger = close[1] - atrCount * ATR(length, method)[1];`,
    long: { exit: 'low < trigger' },
    touch: 'plot level = trigger;\nplot touched = if scan then Min(open, trigger) else Double.NaN;',
  },
]

export function presetRole(preset: Preset) {
  const signals = preset.long ?? preset.short!
  if (preset.touch) return 'Touch study'
  if (signals.entry && signals.exit) return 'Strategy'
  return signals.entry ? 'Entry' : 'Exit'
}
export function presetSides(preset: Preset): Side[] {
  const sides: Side[] = []
  if (preset.long) sides.push('Long')
  if (preset.short) sides.push('Short')
  return sides
}
export const strategyPresetMap = strategyPresets.map((preset) => ({
  title: preset.title,
  kind: presetRole(preset),
  sides: presetSides(preset),
  limit: preset.scope ?? '',
}))

type Companion = { name: string; controls?: Controls; condition: string }
export function companions(preset: Preset): Companion[] {
  if (presetRole(preset) === 'Exit')
    return [
      { name: 'GapUpLE', condition: gapLong },
      { name: 'InsideBarLE', condition: insideLong },
      {
        name: 'KeyRevLE',
        condition: 'low < Lowest(low, priorLows)[1] and close > close[1]',
        controls: { priorLows: 5 },
      },
    ]
  if (presetRole(preset) !== 'Entry') return []
  if (preset.short)
    return [{ name: 'Donchian · short exit', condition: downBand, controls: { exitBars: 15 } }]
  return [
    { name: 'Donchian · long exit', condition: upBand, controls: { exitBars: 15 } },
    { name: 'KeyRevLX', condition: keyExit, controls: { priorHighs: 5 } },
  ]
}
export const priceChoices = ['open', 'high', 'low', 'close']
export const methodChoices = [simple, exponential, 'AverageType.WEIGHTED', wilders, 'AverageType.HULL']
export function choicesFor(value: string | number) {
  if (typeof value === 'number') return []
  if (value === 'yes' || value === 'no') return ['yes', 'no']
  return value.startsWith('AverageType.') ? methodChoices : priceChoices
}
export function parameterLabel(key: string) {
  return (key.charAt(0).toUpperCase() + key.slice(1))
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/ ([A-Z])([a-z])/g, (_, letter, rest) => ' ' + letter.toLowerCase() + rest)
}
export function buildPreset(
  preset: Preset,
  side: Side,
  changes: Record<string, string> = {},
  partner = '',
) {
  const signals = side === 'Long' ? preset.long : side === 'Short' ? preset.short : undefined
  if (!signals) throw Error('Select an available side.')
  const companion = companions(preset).find((c) => c.name === partner)
  if (partner && !companion) throw Error('Choose a matching entry or exit.')
  const params = { ...preset.controls, ...companion?.controls }
  if (Object.keys(changes).some((key) => !Object.hasOwn(params, key)))
    throw Error('Unknown preset parameter.')
  const inputs = Object.entries(params).map(([key, original]) => {
    const value = changes[key] ?? String(original)
    const options = choicesFor(original)
    if (
      typeof value !== 'string' ||
      (options.length
        ? !options.includes(value)
        : value.length > 18 || !/^\d+(?:\.\d+)?$/.test(value) || Number(value) > 1e15)
    )
      throw Error(
        'Check ' +
          parameterLabel(key) +
          '. Use ' +
          (options.length ? 'one of the listed choices.' : 'a nonnegative decimal value.'),
      )
    if (key === 'adxLevel' && Number(value) >= 100) throw Error('Use an ADX crossing level below 100.')
    if (key === 'critical' && Number(value) >= 100) throw Error('Use a VPN crossing level below 100.')
    return 'input ' + key + ' = ' + value + ';'
  })
  const entry = signals.entry ?? companion?.condition
  const exit = signals.exit ?? companion?.condition
  const paired = !!entry && !!exit
  const heading =
    '# ' +
    preset.title +
    (partner ? ' + ' + partner : '') +
    ' · ' +
    side +
    ' · ' +
    (paired
      ? 'next-open simulation'
      : preset.touch
        ? 'observed touch only'
        : signals.entry
          ? 'entry signal only'
          : 'exit signal only')
  const lines = [heading]
  if (!paired)
    lines.push(
      '# ' +
        (preset.touch
          ? 'No intrabar execution. A matching ' + (signals.entry ? 'exit' : 'entry') + ' is absent.'
          : 'Add a matching ' + (signals.entry ? 'exit' : 'entry') + ' to simulate fills.'),
    )
  if (preset.lower || (!paired && !preset.touch)) lines.push('declare lower;')
  lines.push(...inputs)
  if (preset.setup) lines.push(preset.setup)
  if (signals.lines) lines.push(signals.lines)
  if (paired) {
    lines.push(
      'AddOrder(OrderType.' + (side === 'Long' ? 'BUY_TO_OPEN' : 'SELL_TO_OPEN') + ', ' + entry + ');',
    )
    lines.push(
      'AddOrder(OrderType.' + (side === 'Long' ? 'SELL_TO_CLOSE' : 'BUY_TO_CLOSE') + ', ' + exit + ');',
    )
  } else {
    lines.push('plot scan = ' + (entry ?? exit) + ';')
    if (preset.touch) lines.push('scan.Hide();', preset.touch)
    else lines.push('scan.SetPaintingStrategy(PaintingStrategy.HISTOGRAM);')
  }
  const code = lines.join('\n')
  study(code, [])
  return code
}
