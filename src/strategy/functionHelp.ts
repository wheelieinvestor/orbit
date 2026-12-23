import { examples } from './script.ts'

export type Topic = {
  name: string
  group: string
  notes: string
  sample: string
  expression?: string
}

const topics: Topic[] = []
function lesson(group: string, name: string, notes: string, sample: string) {
  topics.push({ name, group, notes, sample })
}
function formulas(group: string, rows: [string, string][], lower = false) {
  for (const [expression, notes] of rows) {
    const name = expression.split('(')[0]
    const sample = (lower ? 'declare lower;\n' : '') + 'plot result = ' + expression + ';'
    topics.push({ name, group, notes, sample, expression })
  }
}

formulas('Studies', [
  [
    'Average(close, 20)',
    'Simple moving average of the last 20 closes, including this bar. Whole lengths run from 1 to 250.',
  ],
  ['SMA(close, 12)', 'Short form for a simple moving average with an explicit length.'],
  ['ExpAverage(close, 8)', 'Exponential moving average, seeded with a full simple average.'],
  ['EMA(close, 9)', 'Short form for an exponential moving average with an explicit length.'],
  ['WMA(close, 9)', 'Weighted moving average. The newest observation has the largest weight.'],
  [
    'WildersAverage(close, 14)',
    'Wilder smoothing. Each update applies a weight of one divided by the length.',
  ],
  [
    'MovingAverage(AverageType.HULL, close, 21)',
    'Choose SIMPLE, EXPONENTIAL, WEIGHTED, WILDERS or HULL.',
  ],
  [
    'EMA2(close, 0, 0.2)',
    'Exponential smoothing from the first observation. Use zero prefetch and a factor above 0 through 1.',
  ],
  ['SimpleMovingAvg(length = 9).SMA', 'A study reference. Also accepts price and zero displacement.'],
  [
    'MovAvgExponential(length = 9).AvgExp',
    'Exponential average study output. Displacement must be zero.',
  ],
  ['HullMovingAvg(length = 20).HMA', 'Hull moving average study output. Displacement must be zero.'],
  [
    'BollingerBands(length = 20).UpperBand',
    'Bands around a moving average. Choose MidLine, UpperBand or LowerBand.',
  ],
  [
    'KeltnerChannels(length = 20).Lower_Band',
    'True range channels. Choose Avg, Upper_Band or Lower_Band.',
  ],
])
formulas(
  'Studies',
  [
    [
      'RSI(length = 14, price = close)',
      'Relative strength index. Defaults to Wilder smoothing. Select RSI, OverBought or OverSold.',
    ],
    ['ATR(14)', 'Average true range. Includes gaps from the previous close.'],
    ['TrueRange(high, close, low)', 'Range including the previous close. The first bar is missing.'],
    ['MACD().Diff', 'Moving average convergence divergence. Choose Value, Avg or Diff.'],
    [
      'Momentum(length = 14).Momentum',
      'Change in price over the specified lookback. Also supports ZeroLine.',
    ],
    ['RateOfChange(length = 14).ROC', 'Percentage change over the lookback. Also supports ZeroLine.'],
    [
      'FastKCustom(close, 14)',
      'Current value as a percentage of its rolling range. Returns zero for a flat window.',
    ],
    [
      'Ulcer(close, 14)',
      'Root mean square drawdown from rolling highs. Requires twice the length minus one bar.',
    ],
    ['MoneyFlow(high, close, low, volume, 12)', 'Percentage of typical-price volume on rising bars.'],
    [
      'AccumDist(high, close, low, open, volume)',
      'Running accumulation and distribution using body, range and volume.',
    ],
  ],
  true,
)
formulas('Prices', [
  ['open()', 'Opening price of the current bar. Bare open also works.'],
  ['high()', 'Highest price on this bar. Bare high also works.'],
  ['low()', 'Lowest price on this bar. Bare low also works.'],
  ['close()', 'Closing price. Use close[1] for the previous bar. One symbol and interval per study.'],
  ['hl2()', 'Midpoint of high and low.'],
  ['hlc3()', 'Typical price, the mean of high, low and close.'],
  ['ohlc4()', 'Mean of open, high, low and close.'],
  ['MidBodyVal()', 'Midpoint of open and close.'],
])
formulas(
  'Prices',
  [
    ['volume()', 'Reported bar volume. An unavailable reading stays missing.'],
    ['BodyHeight()', 'Absolute difference between open and close.'],
    ['IsDoji(20, 0.05)', 'Checks the candle body against a fraction of the rolling average body.'],
    ['IsLongWhite(20)', 'Checks a rising body against both shadows and the preceding average body.'],
    ['IsLongBlack(20)', 'Checks a falling body against both shadows and the preceding average body.'],
    ['IsAscending(close, 3)', 'Tests for a positive average slope from earlier body midpoints.'],
    ['IsDescending(close, 3)', 'Tests for a negative average slope from earlier body midpoints.'],
  ],
  true,
)
formulas('Statistics', [
  ['Highest(high, 20)', 'Largest value in the rolling window. Append [1] to exclude this bar.'],
  ['Lowest(low, 20)', 'Smallest value in the rolling window. Append [1] to exclude this bar.'],
  [
    'HighestWeighted(high, 14, -0.1)',
    'Maximum after adding lag times the current coefficient to each value.',
  ],
  [
    'LowestWeighted(low, 14, 0.1)',
    'Minimum after adding lag times the current coefficient to each value.',
  ],
  [
    'Median(close, 20)',
    'Middle value of the window, averaging the two central values for even lengths.',
  ],
  ['Inertia(close, 20)', 'Endpoint of a rolling least-squares regression line. Use two or more bars.'],
  ['First(close)', 'The first value of this sample repeated on every bar.'],
  [
    'GetValue(close, GetMaxValueOffset(high, 20), 20)',
    'Dynamic lookup. The offset and cap must refer to current or earlier bars, up to 250.',
  ],
])
formulas(
  'Statistics',
  [
    ['StDev(close, 20)', 'Rolling population standard deviation.'],
    [
      'StErr(close, 20)',
      'Rolling root mean square residual of a linear regression. Use two or more bars.',
    ],
    ['LinDev(close, 12)', 'Mean absolute deviation from the rolling mean.'],
    [
      'Correlation(close, volume, 20)',
      'Rolling correlation. Missing when either series has no variation.',
    ],
    ['Covariance(close, volume, 20)', 'Rolling population covariance of two series.'],
    [
      'GetMaxValueOffset(high, 20)',
      'Bars since the most recent rolling high. Zero means the current bar.',
    ],
    [
      'GetMinValueOffset(low, 20)',
      'Bars since the most recent rolling low. Zero means the current bar.',
    ],
    ['Sum(volume, 10)', 'Sum over the current and nine preceding bars.'],
    [
      'TotalSum(volume)',
      'Sum from the first loaded bar. A missing observation breaks the running total.',
    ],
  ],
  true,
)

formulas(
  'Time',
  [
    [
      'GetWeek()',
      'Central week 1–53. Orbit starts week 1 on January 1 and advances on Mondays. Compare GetYear as well across years.',
    ],
    ['GetYear()', 'Central calendar year. Daily and weekly bars use the UTC date label.'],
    ['GetMonth()', 'Central month from 1 to 12. Daily and weekly bars use the UTC date label.'],
    ['GetDay()', 'Central day of the year, starting at 1 on January 1.'],
    ['GetYYYYMMDD()', 'Eastern trading date. Daily and weekly bars use the UTC date label.'],
    ['GetDayOfWeek(GetYYYYMMDD())', 'Monday is 1 and Sunday is 7.'],
    ['GetDayOfMonth(GetYYYYMMDD())', 'Calendar day from 1 to 31. Invalid dates are missing.'],
    ['GetTime()', 'Unix timestamp of the selected bar in milliseconds.'],
    ['BarNumber()', 'One-based index from the first loaded bar.'],
    [
      'GetAggregationPeriod()',
      'Chart interval in milliseconds. Compare to AggregationPeriod.DAY or AggregationPeriod.MIN.',
    ],
    [
      'SecondsFromTime(0930)',
      'Seconds since 9:30 a.m. Eastern. Intraday only, zero on daily and weekly bars.',
    ],
    [
      'SecondsTillTime(1600)',
      'Seconds until 4 p.m. Eastern. Intraday only, zero on daily and weekly bars.',
    ],
    [
      'DaysFromDate(20260101)',
      'Calendar days from the supplied YYYYMMDD date to this Eastern bar date.',
    ],
    [
      'DaysTillDate(20261231)',
      'Calendar days from this Eastern bar date to the supplied YYYYMMDD date.',
    ],
    [
      'CountTradingDays(20260101, 20261231)',
      'Inclusive US equity session count for 2021–2028. Invalid or reversed ranges are missing.',
    ],
    [
      'RegularTradingStart(GetYYYYMMDD())',
      'US equity session open in Unix milliseconds, 2021–2028. Closed days are missing.',
    ],
    [
      'RegularTradingEnd(GetYYYYMMDD())',
      'US equity session close in Unix milliseconds including early closes, 2021–2028.',
    ],
  ],
  true,
)

formulas(
  'Math',
  [
    ['AbsValue(close - open)', 'Absolute value.'],
    ['Sqr(close - open)', 'Square the input.'],
    ['Sqrt(volume)', 'Square root. Negative arguments are missing.'],
    ['Exp(1)', 'Natural exponential.'],
    ['Log(close)', 'Natural logarithm.'],
    ['Lg(close)', 'Base-10 logarithm.'],
    ['Sign(close - open)', 'Returns −1, 0 or 1 according to the sign.'],
    ['Ceil(close)', 'Round toward positive infinity to a whole number.'],
    ['Floor(close)', 'Round toward negative infinity to a whole number.'],
    ['Min(open, close)', 'Smaller of two values on the same bar.'],
    ['Max(open, close)', 'Larger of two values on the same bar.'],
    ['Power(close, 2)', 'Raise the first number to the power of the second.'],
    ['Round(close, 2)', 'Round to 0–8 decimal places, halfway values away from zero.'],
    ['RoundUp(close, 2)', 'Round away from zero to 0–8 decimal places.'],
    ['RoundDown(close, 2)', 'Round toward zero to 0–8 decimal places.'],
    ['Sin(BarNumber() / 10)', 'Sine of an angle in radians.'],
    ['Cos(BarNumber() / 10)', 'Cosine of an angle in radians.'],
    ['Tan(BarNumber() / 10)', 'Tangent of an angle in radians.'],
    ['ATan(close - open)', 'Inverse tangent in radians.'],
    ['ASin(0.5)', 'Inverse sine in radians. Use a value from −1 to 1.'],
    ['ACos(0.5)', 'Inverse cosine in radians. Use a value from −1 to 1.'],
    ['IsNaN(close[1])', 'True for missing observations, including warm-up and division by zero.'],
  ],
  true,
)
lesson(
  'Math',
  'IsInfinite',
  'Test a direct result for signed infinity before more arithmetic. Zero divided by zero and missing history are false. Unguarded infinities remain missing in plots and signals.',
  'def ratio = close / (high - low);\nplot safe = if IsInfinite(ratio) then 0 else ratio;',
)
formulas(
  'Logic',
  [
    [
      'If(close > open, high, low)',
      'Choose one of two values. Also accepts if condition then a else b.',
    ],
    ['Between(close, low, high)', 'Includes both boundaries in the supplied order.'],
    [
      'Crosses(close, Average(close, 20), CrossingDirection.ANY)',
      'Choose ABOVE, BELOW or ANY to check for a crossing on this bar.',
    ],
    ['CrossesAbove(close, Average(close, 20))', 'True when the first series crosses above the second.'],
    ['CrossesBelow(close, Average(close, 20))', 'True when the first series crosses below the second.'],
  ],
  true,
)
lesson(
  'Logic',
  'within',
  'Scan for a condition met in a recent window. Combine conditions with and, or and not.',
  examples['Volume breakout scan'],
)
lesson(
  'Logic',
  'fold',
  'Count a bounded range. The upper bound is exclusive. Up to 250 iterations, subject to the shared work limit.',
  examples['Up bars in a window'],
)
lesson(
  'Logic',
  'CompoundValue',
  'Seed a recurrence. Refer only to prior values covered by the seed length.',
  'rec peak = CompoundValue(1, Max(peak[1], high), high);\nplot level = peak;',
)
lesson(
  'Logic',
  'Assert',
  'Validate numeric inputs before saving or applying the script.',
  'input n = 10;\nAssert(n > 1, "Use at least two bars");\nplot mean = Average(close, n);',
)
lesson(
  'Logic',
  'Declarations',
  'Use declare upper or lower first. Set input values and define intermediate series with def. A script may have up to three plots.',
  'declare lower;\ninput n = 10;\ndef avg = Average(close, n);\nplot change = close - avg;',
)
lesson(
  'Logic',
  'Past offsets',
  'Read earlier bars with [1] through [250]. Negative offsets are unavailable in expressions. Use % for a remainder.',
  'plot price = if GetWeek() % 2 == 1 then close[1] else Double.NaN;',
)
lesson(
  'Logic',
  'AddOrder',
  'Simulate a matching pair at the next open. Only the price marker accepts open[-1]. Orders stay inside the backtest.',
  examples['Fixed-size crossover'],
)
lesson(
  'Logic',
  'enter and exit',
  'Use matching signals to simulate a long strategy in the lab.',
  examples['EMA crossover'],
)

for (const [name, description] of [
  ['InertiaAll', 'Fits one least-squares line to the selected sample.'],
  ['StDevAll', 'Repeats the population standard deviation over the selected sample.'],
  ['StErrAll', 'Repeats the root mean square deviation from a single fitted line.'],
])
  lesson(
    'Drawings',
    name,
    'Drawings only. ' +
      description +
      ' Omit length for all loaded bars. A fixed window uses the last 1–250 bars, at least two for a fit. A startDate overrides length. Earlier marks can change in replay.',
    examples['Fitted channel'],
  )
for (const field of ['Day', 'Week', 'Month', 'Year']) {
  const name = 'GetLast' + field
  lesson(
    'Drawings',
    name,
    'Drawings only. Uses the last available bar through the replay cursor. Use Get' +
      field +
      '() for per-bar plots and signals.',
    'plot price = close;\nAddLabel(yes, "' + field + ' " + ' + name + '(), Color.CYAN);',
  )
}
for (const [name, field] of [
  ['HighestAll', 'high'],
  ['LowestAll', 'low'],
])
  lesson(
    'Drawings',
    name,
    'Drawings only. Uses the full loaded range through the replay cursor. Earlier marks can change.',
    'plot price = close;\nAddLabel(yes, AsDollars(' + name + '(' + field + ')), Color.CYAN);',
  )
for (const [name, notes, line] of [
  ['AddLabel', 'Show text at the latest bar.', 'AddLabel(yes, "Last " + AsDollars(close), Color.CYAN);'],
  [
    'AddCloud',
    'Shade between two series. A final yes adds a border.',
    'AddCloud(high, low, Color.CYAN, Color.YELLOW, yes);',
  ],
  [
    'AddChartBubble',
    'Place a caption at a price on matching bars.',
    'AddChartBubble(close crosses above Average(close, 20), low, "Up", Color.GREEN, no);',
  ],
  [
    'AddVerticalLine',
    'Mark a change in the calendar or another condition.',
    'AddVerticalLine(GetWeek() != GetWeek()[1], "Week", Color.LIGHT_GRAY);',
  ],
  ['AsDollars', 'Format a dollar amount in a label or caption.', 'AddLabel(yes, AsDollars(close));'],
  [
    'AsText',
    'Use NumberFormat or 0–8 fixed decimal places. Custom quote labels sort as text.',
    'AddLabel(yes, AsText(close, "%1$.4f"));',
  ],
  [
    'AsPercent',
    'Format a fractional change as a percentage.',
    'AddLabel(yes, AsPercent(close / close[1] - 1));',
  ],
  [
    'Concat',
    'Join text and numbers in a label or caption.',
    'AddLabel(yes, Concat("Bar ", BarNumber()));',
  ],
  [
    'SetChartType',
    'Change the Strategy Lab price display. Original prices still drive calculations.',
    'SetChartType(ChartType.BAR);',
  ],
  ['HidePricePlot', 'Hide the underlying price in Strategy Lab.', 'HidePricePlot();'],
  [
    'SetDefaultColor',
    'Choose a single line color after declaring a plot.',
    'price.SetDefaultColor(Color.CYAN);',
  ],
  [
    'SetStyle',
    'Choose a solid, dotted or dashed line with a Curve constant.',
    'price.SetStyle(Curve.SHORT_DASH);',
  ],
  ['SetLineWeight', 'Set a stroke weight from 1 to 5.', 'price.SetLineWeight(3);'],
  [
    'SetPaintingStrategy',
    'Draw points, arrows or other plot styles.',
    'price.SetPaintingStrategy(PaintingStrategy.LINE_VS_POINTS);',
  ],
  [
    'EnableApproximation',
    'Visually connect finite values across gaps without changing the numeric series.',
    'price.EnableApproximation();',
  ],
  ['Hide', 'Hide a plot while retaining the values used by alerts and scans.', 'price.Hide();'],
  ['HideTitle', 'Remove a plot from the legend.', 'price.HideTitle();'],
  ['HideBubble', 'Hide the last-value marker for this plot.', 'price.HideBubble();'],
  [
    'SetHiding',
    'Use the latest condition to control plot visibility.',
    'price.SetHiding(close < open);',
  ],
  [
    'AssignValueColor',
    'Choose a plot or custom quote foreground color per bar.',
    'price.AssignValueColor(if close > open then Color.GREEN else Color.RED);',
  ],
  [
    'AssignNormGradientColor',
    'Color values relative to a rolling range.',
    'price.AssignNormGradientColor(20, Color.RED, Color.GREEN);',
  ],
  [
    'AssignPriceColor',
    'Color candles by a per-bar condition.',
    'AssignPriceColor(if close > open then Color.UPTICK else Color.CURRENT);',
  ],
  [
    'AssignBackgroundColor',
    'Set the chart tint or custom quote cell background from the latest condition.',
    'AssignBackgroundColor(if close > open then Color.DARK_GREEN else Color.CURRENT);',
  ],
  [
    'CreateColor',
    'Use constant red, green and blue values from 0 to 255.',
    'price.SetDefaultColor(CreateColor(80, 210, 170));',
  ],
  [
    'GetColor',
    'Select a color by index from the ten-color palette.',
    'price.SetDefaultColor(GetColor(2));',
  ],
  [
    'DefineGlobalColor',
    'Assign a case-sensitive GlobalColor name for this script.',
    'DefineGlobalColor("Band", Color.CYAN);\nprice.SetDefaultColor(GlobalColor("Band"));',
  ],
  [
    'DefineColor',
    'Name a plot-specific color and retrieve it with Color.',
    'price.DefineColor("Rise", Color.CYAN);\nprice.AssignValueColor(price.Color("Rise"));',
  ],
  [
    'TakeValueColor',
    'Use the current plot color for a label or caption.',
    'AddLabel(yes, "Close", price.TakeValueColor());',
  ],
])
  lesson('Drawings', name, notes, 'plot price = close;\n' + line)

lesson(
  'Alerts',
  'Alert',
  'Preview a quoted message for a true condition. Create the rule in MarketWatch → Study alerts to monitor new completed bars. Use Alert.ONCE (default) or Alert.BAR. Optional sounds require local audio.',
  'plot mean = Average(close, 15);\nAlert(close crosses above mean, "Above the 15-bar average", Alert.BAR, Sound.Ding);',
)
export const functionTopics: readonly Topic[] = topics
export function searchTopics(query: string, group: string) {
  const key = query.trim().toLowerCase().replace(/\(\)$/, '')
  const words = key.split(/\s+/)
  const matches = functionTopics.filter((topic) => {
    if (group && topic.group !== group) return false
    const text = [topic.name, topic.sample, topic.notes, topic.group].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })
  if (!key) return matches
  function rank({ name }: Topic) {
    const s = name.toLowerCase()
    return s === key ? 0 : s.startsWith(key) ? 1 : s.includes(key) ? 2 : 3
  }
  return matches.sort((a, b) => rank(a) - rank(b))
}
