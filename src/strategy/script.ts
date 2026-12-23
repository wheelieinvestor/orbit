import {
  bounded,
  expressionMemory,
  expressionValue,
  math,
  pair,
  paired,
  unary,
  unarySlot,
} from './math.ts'
import { averageKinds, macd, trueRange, windowed, within } from './indicators.ts'
import { drawingStatistic, statistic } from './statistics.ts'
import {
  displayCommands,
  displayMethods,
  displayParser,
  displayTokens,
  literal,
  namedSlot,
  textStart,
  type StudyDisplay,
  type PlotDisplay,
} from './studyDisplay.ts'
import { referenceStudy, referencedStudies } from './reference.ts'
import {
  aggregation,
  aggregationNames,
  buildClock,
  dateFrom,
  timeSlots,
  fromHHMM,
  type Frame,
} from './sessionClock.ts'
import type { Bar } from '../../shared/model.ts'

export const maxBars = 2500
export const maxLength = 4000
export const foldBudget = 4000
export const examples = {
  'Breakout levels': `input days = 10;
Assert(days > 1, "Choose at least two bars");
SetChartType(ChartType.BAR);
plot highs = if high > Highest(high, days)[1] then high else Double.NaN;
plot lows = if low < Lowest(low, days)[1] then low else Double.NaN;
highs.EnableApproximation();
lows.EnableApproximation();
highs.SetPaintingStrategy(PaintingStrategy.LINE_VS_POINTS);
lows.SetPaintingStrategy(PaintingStrategy.LINE_VS_POINTS);
highs.SetDefaultColor(Color.CYAN);
lows.SetDefaultColor(Color.LIGHT_ORANGE);
AddLabel(yes, "Breakout window " + days, Color.CYAN);`,
  'Volume impulse': `declare lower;
input length = 20;
def baseline = Average(volume, length);
plot impulse = Sign(close - open) * volume / baseline;
impulse.SetPaintingStrategy(PaintingStrategy.HISTOGRAM);
impulse.SetLineWeight(3);
impulse.AssignNormGradientColor(length, Color.LIGHT_RED, Color.LIGHT_GREEN);
AddLabel(yes, "Relative volume " + AsText(AbsValue(impulse)) + "x", impulse.TakeValueColor());`,
  'Trend cloud': `# Two moving averages and their crossover dates
input length = 21;
plot fast = ExpAverage(close, 8);
plot slow = ExpAverage(close, length);
fast.SetDefaultColor(Color.CYAN);
slow.SetDefaultColor(Color.LIGHT_ORANGE);
AddCloud(fast, slow, Color.UPTICK, Color.DOWNTICK);
AddLabel(yes, "Last " + AsDollars(close), Color.CYAN);
AddLabel(yes, if fast > slow then "Fast above" else "Fast below",
         if fast > slow then Color.LIGHT_GREEN else Color.LIGHT_RED,
         Location.TOP_RIGHT);
AddChartBubble(fast crosses above slow, low, "Up", Color.LIGHT_GREEN, no);
AddChartBubble(fast crosses below slow, high, "Down", Color.LIGHT_RED);`,
  'Momentum histogram': `declare lower;
def price = close;
plot change = 100 * (price / price[5] - 1);
change.SetPaintingStrategy(PaintingStrategy.HISTOGRAM);
change.SetLineWeight(3);
change.AssignValueColor(if change > 0 then Color.LIGHT_GREEN else Color.LIGHT_RED);
AddLabel(yes, "5 bars " + AsPercent(change / 100), change.TakeValueColor());
AddVerticalLine(change crosses above 0, "Positive", Color.LIGHT_GREEN);
AddVerticalLine(change crosses below 0, "Negative", Color.LIGHT_RED, Curve.FIRM);`,
  'Range markers': `# Highlights the extremes through the last replay bar
plot midpoint = hl2();
midpoint.SetStyle(Curve.SHORT_DASH);
AddLabel(yes, "High " + AsDollars(HighestAll(high)), Color.CYAN);
AddLabel(yes, "Low " + AsDollars(LowestAll(low)), Color.LIGHT_ORANGE);
AddChartBubble(high == HighestAll(high), high, "High", Color.CYAN);
AddChartBubble(low == LowestAll(low), low, "Low", Color.LIGHT_ORANGE, no);
AddVerticalLine(GetMonth() != GetMonth()[1], "Month", Color.GRAY, Curve.POINTS);`,
  'Opening half hour': `# Use 1m, 5m, or 15m bars
declare lower;
def intraday = GetAggregationPeriod() < AggregationPeriod.DAY;
def minutes = SecondsFromTime(0930) / 60;
plot early = intraday and minutes >= 0 and minutes < 30;
plot scan = early and close > open;`,
  'Session countdown': `# US equity exchange calendar
declare lower;
def finish = RegularTradingEnd(GetYYYYMMDD());
plot remaining = if GetAggregationPeriod() < AggregationPeriod.DAY then
    Max(0, (finish - GetTime()) / 60000) else 0;
remaining.SetDefaultColor(Color.CYAN);
remaining.SetLineWeight(2);`,
  'Candle body scan': `# Long white body above last bar
input length = 10;
def body = BodyHeight();
plot scan = close > open and body > 1.25 * Average(body,length)
    and MidBodyVal() > high[1];`,
  'Price deviation': `declare lower;
input length = 20;
def price = hlc3();
plot distance = (price - Average(price,length)) / LinDev(price,length);
plot highLine = 2;
plot lowLine = -2;
distance.SetLineWeight(2);
highLine.SetStyle(Curve.SHORT_DASH);
lowLine.SetStyle(Curve.SHORT_DASH);`,
  'Drawdown risk': `declare lower;
input length = 14;
plot risk = Ulcer(close, length);
plot smoothed = EMA2(risk, 0, 0.2);
risk.SetDefaultColor(Color.LIGHT_ORANGE);
smoothed.SetDefaultColor(Color.CYAN);`,
  'Fixed-size crossover': `# Two simulated fills at the next open
input shares = 5;
plot fast = ExpAverage(close, 8);
plot slow = ExpAverage(close, 21);
AddOrder(OrderType.BUY_TO_OPEN, fast crosses above slow, open[-1], shares);
AddOrder(OrderType.SELL_TO_CLOSE, fast crosses below slow, open[-1], shares);`,
  'Short breakdown': `plot support = Lowest(low, 10)[1];
plot trend = Average(close, 20);
AddOrder(OrderType.SELL_TO_OPEN, close crosses below support);
AddOrder(OrderType.BUY_TO_CLOSE, close crosses above trend);`,
  'Volume balance': `declare lower;
def delta = Sign(close - close[1]) * volume;
plot balance = CompoundValue(1, balance[1] + delta, 0);`,
  'Percent from 20-bar high': `declare lower;
plot offHigh = Round(100 * (close / Highest(high, 20) - 1), 2);`,
  'EMA crossover': `# Buy when the faster average crosses above
plot fast = EMA(close, 8);
plot slow = EMA(close, 21);
enter = crossesAbove(fast, slow);
exit = crossesBelow(fast, slow);`,
  'Trend with RSI filter': `input price = close;
input length = 8;
input useFilter = yes;
plot fast = ExpAverage(price, length);
plot slow = Average(price, 21);
def strength = RSI(length = 14, price = price);
def ready = if useFilter then strength between 50 and 75 else yes;
enter = fast crosses above slow and ready;
exit = fast crosses below slow or strength is less than 40;`,
  'Range breakout': `# Compare with prior bars only
plot ceiling = highest(high, 12)[1];
plot floor = lowest(low, 6)[1];
enter = close > ceiling;
exit = close < floor;`,
  'RSI pullback': `plot trend = SMA(close, 20);
def strength = RSI(close, 5);
enter = strength < 35 and close > trend;
exit = strength > 65 or close < trend;`,
  'Volatility bands': `plot basis = SMA(close, 20);
def width = 2 * stdev(close, 20);
plot upper = basis + width;
plot lower = basis - width;
enter = close < lower;
exit = close > basis;`,
  'MACD momentum': `declare lower;
plot momentum = MACD().Value;
plot signal = MACD().Avg;
plot baseline = 0;
enter = momentum crosses above signal;
exit = momentum crosses below signal;`,
  'ATR channel': `input length = 14;
plot center = ExpAverage(close, 20);
def width = 2 * ATR(length);
plot upper = center + width;
plot lower = center - width;
enter = close crosses above upper[1];
exit = close crosses below center;`,
  'Volume breakout scan': `declare lower;
def breakout = close crosses above Highest(high, 20)[1];
def active = volume > 1.5 * Average(volume, 20)[1];
plot scan = (breakout and active) within 3 bars;`,
  'Hull trend': `input length = 21;
plot trend = MovingAverage(AverageType.HULL, close, length);
enter = trend > trend[1] and close crosses above trend;
exit = close crosses below trend;`,
  'Up bars in a window': `declare lower;
input length = 14;
def change = close - open;
plot greenBars = fold k = 0 to length with hits do
    hits + (GetValue(change, k, length - 1) > 0);
greenBars.SetDefaultColor(Color.LIGHT_GREEN);`,
  'Close at recent extremes': `input length = 20;
plot upper = GetValue(close, GetMaxValueOffset(high, length), length);
plot lower = GetValue(close, GetMinValueOffset(low, length), length);
upper.SetDefaultColor(Color.CYAN);
lower.SetDefaultColor(Color.YELLOW);`,
  'Regression envelope': `input length = 30;
plot line = Inertia(close, length);
def band = 2 * StErr(close, length);
plot upper = line + band;
plot lower = line - band;
line.SetDefaultColor(Color.CYAN);
upper.SetDefaultColor(Color.LIGHT_GRAY);
lower.SetDefaultColor(Color.LIGHT_GRAY);`,
  'Fitted channel': `# One retrospective fit through the replay cursor
input length = 30;
plot price = close;
price.SetDefaultColor(Color.LIGHT_GRAY);
AddCloud(InertiaAll(close, length) + StErrAll(close, length),
         InertiaAll(close, length) - StErrAll(close, length),
         Color.CYAN, Color.CYAN, yes);
AddLabel(yes, "Fit " + AsText(InertiaAll(close, length)), Color.CYAN);
AddLabel(yes, "Std dev " + AsText(StDevAll(close, length)), Color.LIGHT_ORANGE);
AddLabel(yes, "Week " + GetLastWeek(), Color.LIGHT_GRAY);`,
}
type Series = Float64Array
export type PlotStroke = {
  width?: 1 | 2 | 3 | 4 | 5
  pattern?: 'Solid' | 'Dotted' | 'Dashed' | 'LargeDashed' | 'SparseDotted'
}
export interface Study {
  pane?: 'upper' | 'lower'
  alerts?: ScriptAlert[]
  plots: ({ name: string; values: Series; color?: string } & PlotStroke & PlotDisplay)[]
  display?: StudyDisplay
  enter?: Series
  exit?: Series
  side?: 'long' | 'short'
  fixedShares?: number
}
export const alertSounds = ['NoSound', 'Bell', 'Ding', 'Ring', 'Chimes'] as const
export type AlertSound = (typeof alertSounds)[number]
export interface ScriptAlert {
  text: string
  frequency: 'Once' | 'Bar'
  sound: AlertSound
  values: Float64Array
}
export function signalAt({ enter, exit, plots }: Study, i: number) {
  if (enter) {
    if (exit?.[i]) return 'Exit'
    if (!Number.isFinite(enter[i]) || !Number.isFinite(exit?.[i])) return 'Warm-up'
    return enter[i] ? 'Entry' : '—'
  }
  const condition = plots.find((p) => p.name === 'scan')?.values[i]
  if (condition === undefined) return 'Study'
  if (!Number.isFinite(condition)) return 'Warm-up'
  return condition ? 'Match' : 'No match'
}

const operators = new Map<string, number>([
  ['or', 1],
  ['and', 2],
  ['crosses', 3],
  ['within', 3],
  ['is', 3],
  ['equals', 3],
  ['between', 3],
  ['==', 3],
  ['!=', 3],
  ['<', 3],
  ['<=', 3],
  ['>', 3],
  ['>=', 3],
  ['+', 4],
  ['-', 4],
  ['*', 5],
  ['/', 5],
  ['%', 5],
] as const)
function binary(op: string, x: number, y: number) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return NaN
  switch (op) {
    case '+':
      return x + y
    case '-':
      return x - y
    case '*':
      return x * y
    case '/':
      return x / y
    case '%':
      return x % y
    case '>':
      return Number(x > y)
    case '>=':
      return Number(x >= y)
    case '<':
      return Number(x < y)
    case '<=':
      return Number(x <= y)
    case '==':
      return Number(x === y)
    case '!=':
      return Number(x !== y)
    case 'and':
      return Number(!!x && !!y)
    case 'or':
      return Number(!!x || !!y)
    default:
      throw Error('Unknown operator.')
  }
}

function cross(a: Series, b: Series, direction: string) {
  return a.map((v, i) => {
    if (!i || ![v, b[i], a[i - 1], b[i - 1]].every(Number.isFinite)) return NaN
    const up = v > b[i] && a[i - 1] <= b[i - 1]
    const down = v < b[i] && a[i - 1] >= b[i - 1]
    return Number(direction === 'above' ? up : direction === 'below' ? down : up || down)
  })
}

const fields = ['open', 'high', 'low', 'close', 'volume'] as const
const flags = new Map([
  ['yes', 1],
  ['true', 1],
  ['no', 0],
  ['false', 0],
])
const declarations = new Set([
  ...displayCommands,
  'declare',
  'input',
  'def',
  'plot',
  'enter',
  'exit',
  'addorder',
  'assert',
  'rec',
])
const reserved = new Set([
  ...declarations,
  ...operators.keys(),
  ...flags.keys(),
  'if',
  'then',
  'else',
  'double',
  'not',
  'crossingdirection',
  'ordertype',
  'above',
  'below',
])
const aliases = new Map([
  ['&&', 'and'],
  ['||', 'or'],
  ['<>', '!='],
])
const windowStudies = new Set([
  'average',
  'expaverage',
  'sma',
  'ema',
  'highest',
  'lowest',
  'rsi',
  'stdev',
  'sum',
  'wildersaverage',
  'wma',
  'median',
  'getmaxvalueoffset',
  'getminvalueoffset',
  'inertia',
  'sterr',
  'lindev',
  'ulcer',
  'fastkcustom',
  'isascending',
  'isdescending',
])
const integerOperators = new Set(['+', '-', '*', '/', '%'])
const drawingCalls = new Map(
  [
    ['HighestAll', 'Highest'],
    ['LowestAll', 'Lowest'],
    ['InertiaAll', 'Inertia'],
    ['StDevAll', 'StDev'],
    ['StErrAll', 'StErr'],
    ['GetLastDay', 'GetDay'],
    ['GetLastWeek', 'GetWeek'],
    ['GetLastMonth', 'GetMonth'],
    ['GetLastYear', 'GetYear'],
  ].map(([name, alternative]) => [name.toLowerCase(), { name, alternative }] as const),
)
const localKeywords = new Set(['to', 'with', 'while', 'do'])
type Scalar = (index: number) => number
function historyAt(data: Series, index: number, lag: number, max: number) {
  return Number.isInteger(lag) && lag >= 0 && lag <= max && lag <= index ? data[index - lag] : NaN
}

// Count original tokens before joining wrapped expressions. Keep the opening
// line of each declaration so a malformed expression can be found in the editor.
function tokenize(script: string) {
  const groups: { line: number; parts: string[] }[] = []
  let budget = 256
  for (const [i, raw] of script.split('\n').entries()) {
    const parts = displayTokens(raw, i + 1)
    if (!parts.length) continue
    budget -= parts.length
    if (budget < 0) throw Error('Line ' + (i + 1) + ' · Use at most 256 tokens per script.')
    const group = groups.at(-1)
    if (
      group &&
      !declarations.has(parts[0]) &&
      !(parts[0] === 'alert' && parts[1] === '(') &&
      !(parts[1] === '.' && displayMethods(parts[2])) &&
      group.parts.at(-1) !== ';'
    )
      group.parts.push(...parts)
    else groups.push({ line: i + 1, parts })
  }
  return groups
}

// Parse a bounded expression language directly to causal numeric series. No
// dynamic code, object traversal, arbitrary calls, user recursion or future data.
export function study(script: string, bars: readonly Bar[], frame?: Frame): Study {
  if (script.length > maxLength || bars.length > maxBars) throw Error('Study exceeds the size limit.')
  const vars = new Map<string, Series>()
  const inputs = new Map<string, number>()
  const methods = new Map<string, string>()
  const clock = buildClock(bars, frame)
  const guard = expressionMemory()
  const constant = (v: number) => new Float64Array(bars.length).fill(v)
  for (const field of fields)
    vars.set(
      field,
      Float64Array.from(bars, (b) => bounded(b[field] ?? NaN)),
    )
  const result: Study = { plots: [] }
  const display = displayParser(result, bars.length)
  let signals: 'local' | 'addorder' | undefined
  let remainingFoldWork = foldBudget
  for (const { line, parts } of tokenize(script)) {
    let offset = 0
    let inFold = false
    let drawing = false
    let target = ''
    function peek(ahead = 0) {
      const token = parts[offset + ahead] ?? ''
      return aliases.get(token) ?? token
    }
    function problem(message: string): never {
      throw Error('Line ' + line + ' · ' + message)
    }
    function take() {
      const token = peek()
      if (!token) problem('Expression is incomplete.')
      offset++
      return token
    }
    function accept(value: string) {
      if (peek() !== value) return false
      offset++
      return true
    }
    function expect(value: string) {
      if (!accept(value)) problem('Expected “' + value + '”.')
    }
    function number(token: string) {
      const n = Number(token)
      if (!/^[.\d]/.test(token) || !Number.isFinite(n) || n > 1e15) problem('Invalid number.')
      return n
    }
    // Loop counts and history caps must be known even during zero-bar
    // validation. This grammar never evaluates a price, clock or user call.
    function constantMath(min = 1): number {
      const token = take()
      let x: number
      if (token === '(') {
        x = constantMath()
        expect(')')
      } else if (token === '-') x = -constantMath(6)
      else x = inputs.get(token) ?? number(token)
      while (integerOperators.has(peek())) {
        const precedence = operators.get(peek())!
        if (precedence < min) break
        const op = take()
        x = bounded(binary(op, x, constantMath(precedence + 1)))
      }
      return x
    }
    function period() {
      const n = constantMath()
      if (!Number.isInteger(n) || n < 1 || n > 250)
        problem('Use a whole period or past offset from 1 to 250.')
      return n
    }
    function count(maximum = 250) {
      const n = constantMath()
      if (!Number.isInteger(n) || n < 0 || n > maximum)
        problem('Use a whole constant from 0 to ' + maximum + '.')
      return n
    }
    function slots(names: string[], read: (name: string) => void) {
      const seen = new Set<string>()
      let named = false
      if (peek() !== ')') {
        do {
          const labeled = peek(1) === '='
          if (named && !labeled) problem('Name remaining arguments.')
          const name = labeled ? namedSlot(take()) : names[seen.size]
          if (labeled) {
            named = true
            expect('=')
          }
          if (!names.includes(name) || seen.has(name)) problem('Unknown or repeated study argument.')
          seen.add(name)
          read(name)
        } while (accept(','))
      }
      expect(')')
    }
    function getValue<T>(readOffset: () => T) {
      let source: Series | undefined,
        lag: T | undefined,
        max = 250
      let start = 0,
        stop = 0
      slots(['data', 'dynamicoffset', 'maxoffset'], (name) => {
        if (name === 'data') source = expr()
        else if (name === 'maxoffset') max = count() || 250
        else {
          start = offset
          if (peek() === '-') problem('Use a current or past GetValue offset.')
          lag = readOffset()
          stop = offset
        }
      })
      if (!source || lag === undefined) problem('Specify data and an offset for GetValue.')
      // Check simple numeric and input expressions before execution. A
      // series-valued offset is validated per bar at its only read site.
      if (
        parts
          .slice(start, stop)
          .every(
            (s) =>
              inputs.has(s) || /^[.\d]/.test(s) || integerOperators.has(s) || s === '(' || s === ')',
          )
      ) {
        const end = offset
        offset = start
        const n = count()
        if (n > max || offset !== stop) problem('GetValue exceeds its maximum offset.')
        offset = end
      }
      return { source, lag, max }
    }
    function averageType() {
      const id = take()
      if (methods.has(id) && peek() !== '.') return methods.get(id)!
      if (id !== 'averagetype') problem('Choose an AverageType constant.')
      expect('.')
      return averageKinds.get(take()) ?? problem('Unknown average type.')
    }
    function input(name: string) {
      if (fields.some((f) => f === peek())) return vars.get(take())!
      if (flags.has(peek())) return constant(flags.get(take())!)
      const value = (accept('-') ? -1 : 1) * number(take())
      inputs.set(name, value)
      return constant(value)
    }
    function indicator(fn: string) {
      if (fn === 'rsi') {
        // Keep the existing RSI(price, length) shorthand. Other study
        // parameters are named so price and length cannot trade places.
        let price = vars.get('close')!,
          n = 14,
          kind = 'wildersaverage'
        let bought = 70,
          sold = 30
        const firstIsLength =
          peek(1) === ')' || (peek(1) === ',' && peek(3) === '=' && peek(2) !== 'length')
        const fields = firstIsLength ? ['length', 'price'] : ['price', 'length']
        slots([...fields, 'averagetype', 'overbought', 'oversold'], (name) => {
          if (name === 'price') price = expr()
          else if (name === 'length') n = period()
          else if (name === 'averagetype') kind = averageType()
          else if (name === 'overbought') bought = count(100)
          else sold = count(100)
        })
        if (sold > bought) problem('RSI oversold must not exceed overbought.')
        const output = accept('.') ? take() : 'rsi'
        if (output === 'overbought') return constant(bought)
        if (output === 'oversold') return constant(sold)
        if (output !== 'rsi') problem('Choose RSI, OverBought or OverSold.')
        if (kind === 'wildersaverage') return windowed('rsi', price, n)
        const delta = price.map((v, i) => (i ? v - price[i - 1] : NaN))
        const changes = windowed(kind, delta, n)
        const absolute = windowed(kind, delta.map(Math.abs), n)
        return changes.map((v, i) => (absolute[i] === 0 ? 50 : bounded(50 * (1 + v / absolute[i]))))
      }
      let source: Series | undefined, n: number | undefined
      const trend = fn === 'isascending' || fn === 'isdescending'
      slots([trend ? 'value' : 'data', 'length'], (name) => {
        if (name !== 'length') source = expr()
        else n = period()
      })
      if (!source) problem('Specify the input series.')
      if (trend) {
        const length = n ?? 3
        remainingFoldWork -= length
        if (remainingFoldWork < 0) problem('Reduce the lengths of trend studies and folds.')
        return source.map((v, i) => {
          if (i < length || !Number.isFinite(v)) return NaN
          let total = 0
          for (let k = 1; k <= length; k++) total += (v - (bars[i - k].close + bars[i - k].open) / 2) / k
          return !Number.isFinite(total) ? NaN : +(fn === 'isascending' ? total > 0 : total < 0)
        })
      }
      if (fn === 'fastkcustom') {
        const high = windowed('highest', source, n ?? 14),
          low = windowed('lowest', source, n ?? 14)
        return source.map((v, i) =>
          high[i] === low[i] ? 0 : bounded(((v - low[i]) / (high[i] - low[i])) * 100),
        )
      }
      if (fn === 'ulcer') {
        const length = n ?? 14
        const peak = windowed('highest', source, length)
        const squares = source.map((v, i) => bounded((100 * ((v - peak[i]) / peak[i])) ** 2))
        return windowed('sma', squares, length).map((v) => Math.sqrt(Math.max(0, v)))
      }
      if (fn === 'average' || fn === 'expaverage')
        return windowed(fn === 'average' ? 'sma' : 'ema', source, n ?? 12)
      if (['sum', 'wildersaverage', 'wma'].includes(fn))
        return windowed(fn, source, n ?? (fn === 'wma' ? 9 : 12))
      if (fn === 'getminvalueoffset' || fn === 'getmaxvalueoffset') return windowed(fn, source, n ?? 25)
      if (fn === 'lindev') {
        remainingFoldWork -= n ?? 12
        if (remainingFoldWork < 0) problem('Reduce the total length of rolling deviations and folds.')
        return windowed(fn, source, n ?? 12)
      }
      if (['stdev', 'sterr', 'median', 'highest', 'lowest'].includes(fn))
        return windowed(fn, source, n ?? 12)
      if (n === undefined) problem('Specify the study period.')
      return windowed(fn, source, n)
    }
    function relationship(fn: string) {
      let a: Series | undefined,
        b: Series | undefined,
        length = 10
      slots(['data1', 'data2', 'length'], (name) => {
        if (name === 'data1') a = expr()
        else if (name === 'data2') b = expr()
        else length = period()
      })
      if (!a || !b) problem('Specify both data series.')
      return statistic(fn, a, length, b)
    }
    function single<T>(name: string, parse: () => T): T {
      if (peek(1) === '=') {
        expect(name)
        expect('=')
      }
      const value = parse()
      expect(')')
      return value
    }
    function mathPair<T>(fn: string, parse: () => T): [T, T] {
      const names = fn === 'power' ? ['number', 'power'] : ['value1', 'value2']
      const values = new Map<string, T>()
      slots(names, (name) => {
        values.set(name, parse())
      })
      if (values.size !== 2) problem('Specify two arguments.')
      return [values.get(names[0])!, values.get(names[1])!]
    }
    function rounding<T>(fn: string, parse: () => T) {
      let source: T | undefined,
        places = 2
      slots(['number', 'numberofdigits'], (name) => {
        if (name === 'number') source = parse()
        else places = count(8)
      })
      if (source === undefined) problem('Specify a number to round.')
      const factor = 10 ** places
      const op = fn === 'round' ? Math.round : fn === 'roundup' ? Math.ceil : Math.floor
      return {
        source,
        round: (v: number) => bounded((Math.sign(v) * op(Math.abs(v) * factor)) / factor),
      }
    }
    // Each function accepts only documented argument slots and numeric series.
    // A selector following MACD is a literal output name, never object traversal.
    function composite(fn: string) {
      const names =
        fn === 'atr'
          ? ['length', 'averagetype']
          : fn === 'macd'
            ? ['fastlength', 'slowlength', 'macdlength', 'averagetype']
            : fn === 'truerange'
              ? ['high', 'close', 'low']
              : ['averagetype', 'data', 'length']
      const columns = new Map<string, Series>()
      const periods = new Map<string, number>()
      let method = fn === 'atr' ? 'wildersaverage' : fn === 'macd' ? 'ema' : 'sma'
      slots(names, (name) => {
        if (name === 'averagetype') method = averageType()
        else if (name.endsWith('length')) periods.set(name, period())
        else columns.set(name, expr())
      })
      if (fn === 'movingaverage') {
        const series = columns.get('data')
        if (!series) problem('Specify the input series.')
        return windowed(method, series, periods.get('length') ?? 12)
      }
      if (fn === 'macd') {
        const output = accept('.') ? take() : 'value'
        if (!['value', 'avg', 'diff'].includes(output)) problem('Choose MACD Value, Avg or Diff.')
        return macd(
          vars.get('close')!,
          periods.get('fastlength') ?? 12,
          periods.get('slowlength') ?? 26,
          periods.get('macdlength') ?? 9,
          method,
          output,
        )
      }
      if (fn === 'truerange' && columns.size !== 3) problem('Use TrueRange(high, close, low).')
      if (fn === 'atr' && accept('.')) expect('atr')
      const data = fn === 'atr' ? vars : columns
      const range = trueRange(data.get('high')!, data.get('close')!, data.get('low')!)
      return fn === 'atr' ? windowed(method, range, periods.get('length') ?? 14) : range
    }
    function readAggregation() {
      expect('.')
      const minutes = aggregationNames.get(take()) ?? problem('Unknown aggregation period.')
      return minutes * 60000
    }
    function callArgs(names: string[]) {
      const args = new Map<string, Series>()
      slots(names, (key) => args.set(key, expr()))
      if (args.size !== names.length) problem('Specify ' + names.join(', ') + '.')
      return names.map((k) => args.get(k)!)
    }
    function clockCall(fn: string) {
      const names = timeSlots.get(fn)!
      if (fn === 'secondsfromtime' || fn === 'secondstilltime') {
        const val = single(names[0], constantMath)
        if (!Number.isFinite(fromHHMM(val))) problem('Specify an Eastern time from 0000 through 2359.')
        return clock(fn, [constant(val)])
      }
      return clock(fn, callArgs(names))
    }
    function fullSample(fn: string): Series {
      const { name, alternative } = drawingCalls.get(fn)!
      if (!drawing)
        problem(name + ' is for drawings only. Use ' + alternative + ' for a per-bar calculation.')
      if (fn.startsWith('getlast')) {
        expect(')')
        return constant(clock(alternative.toLowerCase(), []).at(-1) ?? NaN)
      }
      if (fn === 'highestall' || fn === 'lowestall') {
        const data = single('data', expr)
        let edge = NaN
        const choose = fn === 'highestall' ? Math.max : Math.min
        for (const value of data)
          if (Number.isFinite(value)) edge = Number.isFinite(edge) ? choose(edge, value) : value
        return constant(edge)
      }
      let data: Series | undefined,
        length: number | undefined,
        date = 0,
        time = 0,
        extendLeft = false
      slots(['data', 'length', 'startdate', 'starttime', 'extendtoleft', 'extendtoright'], (key) => {
        if (key === 'data') data = expr()
        else if (key === 'length') length = period()
        else if (key === 'startdate') date = constantMath()
        else if (key === 'starttime') time = constantMath()
        else {
          const flag = flags.has(peek()) ? flags.get(take())! : count(1)
          if (key === 'extendtoleft') extendLeft = !!flag
          else if (flag)
            problem(name + ' cannot extend beyond the last loaded bar. Use extendToRight = no.')
        }
      })
      if (!data) problem('Specify the input series for ' + name + '.')
      if (date !== 0 && !Number.isFinite(dateFrom(date)))
        problem('Use a valid startDate in YYYYMMDD format.')
      if (!Number.isFinite(fromHHMM(time))) problem('Use an Eastern startTime in HHMM format.')
      if (time && !date) problem('A nonzero startTime requires a startDate.')
      // Saved formulas may be reused with a different chart interval.
      if (time && !(aggregation(frame) < 86400000)) return constant(NaN)
      if (!date && length === 1 && fn !== 'stdevall') problem('Use at least two bars for a fitted line.')
      let start = length === undefined ? 0 : data.length - length
      if (date) {
        const days = clock('getyyyymmdd', [])
        const seconds = time ? clock('secondsfromtime', [constant(time)]) : undefined
        start = days.findIndex((d, i) => d > date || (d === date && (!seconds || seconds[i] >= 0)))
      }
      return drawingStatistic(alternative.toLowerCase(), data, start, extendLeft)
    }
    // Both If(a,b,c) and if (a) then b else c are legal. Only a top-level
    // comma in the parenthesized list denotes the function form.
    function ifCall() {
      if (peek() !== '(') return false
      let depth = 0
      for (let j = offset; j < parts.length; j++) {
        if (parts[j] === '(') depth++
        else if (parts[j] === ')' && --depth === 0) return false
        else if (parts[j] === ',' && depth === 1) return true
      }
      return false
    }
    function doubleValue() {
      expect('.')
      if (accept('positive_infinity')) return Infinity
      if (accept('negative_infinity')) return -Infinity
      expect('nan')
      return NaN
    }
    function choose(test: Series, a: Series, b: Series) {
      const yes = guard.read(a),
        no = guard.read(b)
      return guard.keep(test.map((v, i) => (!Number.isFinite(v) ? NaN : v ? yes[i] : no[i])))
    }
    function atom(): Series {
      const external = peek(2) === '(' && /^[a-z]/.test(peek(1)) && accept('reference')
      const token = take()
      if (
        external &&
        (peek() !== '(' || (!referencedStudies.has(token) && !['rsi', 'macd', 'atr'].includes(token)))
      )
        problem('Use a supported study reference with parentheses.')
      if (token === 'fold' && peek(1) === '=') return fold()
      if (token === '(') {
        const value = expr()
        expect(')')
        return value
      }
      if (token === 'if') {
        if (ifCall()) {
          expect('(')
          const [test, a, b] = callArgs(['condition', 'truevalue', 'falsevalue'])
          return choose(test, a, b)
        }
        const condition = expr()
        expect('then')
        const yes = expr()
        expect('else')
        const no = expr()
        return choose(condition, yes, no)
      }
      if (token === '-') return guard.keep(guard.read(expr(6)).map((v) => -v))
      if (token === '!' || token === 'not')
        return expr(6).map((v) => (!Number.isFinite(v) ? NaN : Number(!v)))
      if (/^[.\d]/.test(token)) return constant(number(token))
      if (flags.has(token)) return constant(flags.get(token)!)
      if (token === 'double') return guard.keep(constant(doubleValue()))
      if (token === 'aggregationperiod' && peek() === '.') return constant(readAggregation())
      if (!accept('(')) return vars.get(token) ?? problem('Unknown name “' + token.slice(0, 32) + '”.')
      // These calls can inspect the complete sample only within a display
      // statement. No display expression is added to the numeric environment.
      if (drawingCalls.has(token)) return fullSample(token)
      if (timeSlots.has(token)) return clockCall(token)
      if (fields.some((f) => f === token)) {
        if (peek() !== ')')
          problem(
            'Price and volume calls use the selected symbol and interval only. Omit their arguments.',
          )
        expect(')')
        return vars.get(token)!
      }
      if (token === 'first') {
        const data = single('data', expr)
        return guard.keep(constant(guard.read(data)[0] ?? NaN))
      }
      if (token === 'ema2') {
        let data: Series | undefined,
          smoothing = NaN
        slots(['data', 'prefetch', 'smoothingfactor', 'firstbar'], (key) => {
          if (key === 'data') data = expr()
          else if (key === 'smoothingfactor') smoothing = constantMath()
          else if (count() !== 0)
            problem('EMA2 uses only the loaded history. Use 0 for prefetch and first bar.')
        })
        if (!data || !(smoothing > 0 && smoothing <= 1))
          problem('Specify EMA2 data and a smoothing factor above 0 through 1.')
        let previous = NaN
        return data.map(
          (v) =>
            (previous = Number.isFinite(previous)
              ? bounded(previous + smoothing * (v - previous))
              : bounded(v)),
        )
      }
      if (token === 'highestweighted' || token === 'lowestweighted') {
        let data: Series | undefined,
          coefficient: Series | undefined,
          length = 14
        slots(['data', 'length', 'coefficient'], (key) => {
          if (key === 'length') length = period()
          else if (key === 'coefficient') coefficient = expr()
          else data = expr()
        })
        if (!data || !coefficient) problem('Specify data and a weighting coefficient.')
        remainingFoldWork -= length
        if (remainingFoldWork < 0) problem('Reduce the total lengths of weighted studies and folds.')
        const choose = token === 'highestweighted' ? Math.max : Math.min
        // Each lag uses the coefficient at the evaluation bar, including for a time-varying input.
        const source = data,
          weights = coefficient
        return source.map((v, i) => {
          if (i < length - 1 || !Number.isFinite(weights[i])) return NaN
          let value = v
          for (let k = 1; k < length; k++) value = choose(value, source[i - k] + k * weights[i])
          return bounded(value)
        })
      }
      if (token === 'between') {
        const [test, a, b] = callArgs(['parameter', 'value1', 'value2'])
        return test.map((v, i) =>
          [v, a[i], b[i]].every(Number.isFinite) ? +(a[i] <= v && v <= b[i]) : NaN,
        )
      }
      if (['hl2', 'hlc3', 'ohlc4', 'bodyheight', 'midbodyval'].includes(token)) {
        expect(')')
        return Float64Array.from(bars, ({ open, high, low, close }) => {
          if (token === 'hl2') return (high + low) / 2
          if (token === 'hlc3') return (high + low + close) / 3
          if (token === 'ohlc4') return (open + high + low + close) / 4
          return token === 'bodyheight' ? Math.abs(close - open) : (open + close) / 2
        })
      }
      if (token === 'isdoji' || token === 'islongwhite' || token === 'islongblack') {
        const doji = token === 'isdoji'
        let length = 20,
          factor = 0.05
        slots(doji ? ['length', 'bodyfactor'] : ['length'], (name) => {
          if (name === 'length') length = period()
          else factor = constantMath()
        })
        if (!Number.isFinite(factor) || factor < 0 || factor > 100)
          problem('Use a finite body factor from 0 to 100.')
        const bodies = Float64Array.from(bars, (b) => Math.abs(b.close - b.open))
        const mean = windowed('sma', bodies, length)
        return bodies.map((body, i) => {
          const average = mean[doji ? i : i - 1]
          if (!Number.isFinite(average)) return NaN
          if (doji) return +(body <= factor * average)
          const { open, high, low, close } = bars[i]
          const direction = token === 'islongwhite' ? close > open : close < open
          return +(
            direction &&
            body > average &&
            body > high - Math.max(open, close) &&
            body > Math.min(open, close) - low
          )
        })
      }
      if (token === 'moneyflow') {
        const params = new Map<string, Series>()
        let n = 12
        slots(['high', 'close', 'low', 'volume', 'length'], (key) => {
          if (key === 'length') n = period()
          else params.set(key, expr())
        })
        if (params.size !== 4) problem('Specify high, close, low and volume for MoneyFlow.')
        const prices = params
          .get('high')!
          .map((h, i) => h + params.get('close')![i] + params.get('low')![i])
        const flow = prices.map((v, i) => bounded(v * params.get('volume')![i]))
        const positive = windowed(
          'sum',
          flow.map((v, i) =>
            !Number.isFinite(prices[i - 1]) ? NaN : prices[i] > prices[i - 1] ? v : 0,
          ),
          n,
        )
        const total = windowed('sum', flow, n)
        return positive.map((v, i) =>
          !Number.isFinite(v) ? NaN : total[i] === 0 ? 0 : bounded((100 * v) / total[i]),
        )
      }
      if (token === 'accumdist') {
        const [h, c, l, o, vol] = callArgs(['high', 'close', 'low', 'open', 'volume'])
        let total = 0
        return h.map(
          (v, i) =>
            (total = bounded(
              total +
                (!Number.isFinite(v - l[i])
                  ? NaN
                  : v > l[i]
                    ? ((c[i] - o[i]) / (v - l[i])) * vol[i]
                    : 0),
            )),
        )
      }
      if (referencedStudies.has(token))
        return referenceStudy(token, {
          columns: vars,
          slots,
          source: expr,
          length: period,
          value: constantMath,
          average: averageType,
          output: () => (accept('.') ? take() : undefined),
          problem,
        })
      if (['movingaverage', 'atr', 'macd', 'truerange'].includes(token)) return composite(token)
      if (token === 'barnumber' || token === 'gettime') {
        expect(')')
        return Float64Array.from(bars, (bar, i) => (token === 'barnumber' ? i + 1 : bar.time * 1000))
      }
      if (token === 'totalsum') {
        const source = single('data', expr)
        let total = 0
        return source.map((v) => (total = bounded(total + v)))
      }
      if (token === 'getvalue') {
        const { source, lag, max } = getValue(() => expr())
        const data = guard.read(source)
        return guard.keep(lag.map((v, i) => historyAt(data, i, v, max)))
      }
      if (token === 'round' || token === 'rounddown' || token === 'roundup') {
        const { source, round } = rounding(token, () => expr())
        return source.map(round)
      }
      if (token === 'isnan' || token === 'isinfinite' || math.has(token)) {
        const value = single(unarySlot(token), expr)
        return guard.keep(guard.read(value).map((v) => unary(token, v)))
      }
      if (pair.has(token)) {
        const [a, b] = mathPair(token, () => expr())
        return guard.keep(a.map((v, i) => paired(token, v, b[i])))
      }
      if (['crosses', 'crossesabove', 'crossesbelow'].includes(token)) {
        let a: Series | undefined, b: Series | undefined
        let direction = token.slice(7) || 'any'
        const names = token === 'crosses' ? ['data1', 'data2', 'direction'] : ['data1', 'data2']
        slots(names, (name) => {
          if (name === 'data1') a = expr()
          else if (name === 'data2') b = expr()
          else {
            expect('crossingdirection')
            expect('.')
            direction = take()
            if (!['above', 'below', 'any'].includes(direction)) problem('Use ABOVE, BELOW or ANY.')
          }
        })
        if (!a || !b) problem('Specify two data series for a crossing.')
        return cross(a, b, direction)
      }
      if (token === 'correlation' || token === 'covariance') return relationship(token)
      if (windowStudies.has(token)) return indicator(token)
      return problem(
        'Unknown function “' + token.slice(0, 32) + '”. Check Function help for the supported syntax.',
      )
    }
    function comparison() {
      if (accept('not')) {
        expect('equal')
        expect('to')
        return '!='
      }
      if (accept('equal')) {
        expect('to')
        return '=='
      }
      const direction = take()
      if (direction !== 'less' && direction !== 'greater')
        problem('Use is less than, is greater than or is equal to.')
      expect('than')
      const op = direction === 'less' ? '<' : '>'
      if (peek() === 'or' && peek(1) === 'equal') {
        take()
        take()
        expect('to')
        return op + '='
      }
      return op
    }
    function expr(minimum = 1): Series {
      let a = atom()
      while (accept('[')) {
        const n = period()
        expect(']')
        const input = guard.read(a)
        a = guard.keep(input.map((_, i) => (i < n ? NaN : input[i - n])))
      }
      while (true) {
        const priority = operators.get(peek())
        if (drawing && peek() === '+' && textStart(peek(1))) return a
        if (!priority || priority < minimum) return a
        let op = take()
        if (op === 'within') {
          const n = period()
          if (!accept('bars')) {
            expect('bar')
            if (n !== 1) problem('Use bars for multiple periods.')
          }
          a = within(a, n)
          continue
        }
        if (op === 'crosses') {
          const direction = peek() === 'above' || peek() === 'below' ? take() : 'any'
          a = cross(a, expr(priority + 1), direction)
          continue
        }
        if (op === 'between') {
          const lo = expr(priority + 1)
          expect('and')
          const hi = expr(priority + 1)
          a = a.map((v, i) =>
            [v, lo[i], hi[i]].every(Number.isFinite) ? Number(lo[i] <= v && v <= hi[i]) : NaN,
          )
          continue
        }
        if (op === 'is' && (peek() === 'true' || peek() === 'false')) {
          const truth = take() === 'true'
          a = a.map((v) => (Number.isFinite(v) ? Number(!!v === truth) : NaN))
          continue
        }
        if (op === 'is') op = comparison()
        if (op === 'equals') op = '=='
        const b = expr(priority + 1)
        a = guard.keep(a.map((v, i) => expressionValue(binary(op, v, b[i]))))
      }
    }
    // A scalar expression is compiled once, never reparsed per iteration.
    // No user-defined calls, loop nesting or unbounded history accesses.
    function scalarExpression(
      locals: Map<string, Scalar>,
      self?: { name: string; values: Series; n: number },
    ): Scalar {
      function leaf(): Scalar {
        const t = take()
        if (t === '(') {
          const inner = scalar()
          expect(')')
          return inner
        }
        if (t === 'if') {
          if (ifCall()) {
            expect('(')
            const test = scalar()
            expect(',')
            const yes = scalar()
            expect(',')
            const no = scalar()
            expect(')')
            return (i) => {
              const v = test(i)
              return !Number.isFinite(v) ? NaN : v ? yes(i) : no(i)
            }
          }
          const test = scalar()
          expect('then')
          const yes = scalar()
          expect('else')
          const no = scalar()
          return (i) => {
            const condition = test(i)
            return !Number.isFinite(condition) ? NaN : condition ? yes(i) : no(i)
          }
        }
        if (t === '-' || t === '!' || t === 'not') {
          const source = scalar(6)
          return (i) => {
            const v = source(i)
            return t === '-' ? -v : !Number.isFinite(v) ? NaN : +!v
          }
        }
        if (/^[.\d]/.test(t) || flags.has(t)) {
          const v = flags.get(t) ?? number(t)
          return () => v
        }
        if (t === 'double') {
          const value = doubleValue()
          return () => value
        }
        if (t === 'aggregationperiod' && peek() === '.') {
          const millis = readAggregation()
          return () => millis
        }
        if (accept('(')) {
          if (timeSlots.has(t)) {
            const values = clockCall(t)
            return (i) => values[i]
          }
          if (t === 'barnumber' || t === 'gettime') {
            expect(')')
            return t === 'barnumber' ? (i) => i + 1 : (i) => bars[i].time * 1000
          }
          if (t === 'getvalue') {
            const { source, lag, max } = getValue(() => scalar())
            const data = guard.read(source)
            return (i) => historyAt(data, i, lag(i), max)
          }
          if (t === 'round' || t === 'roundup' || t === 'rounddown') {
            const { source, round } = rounding(t, () => scalar())
            return (i) => round(source(i))
          }
          if (pair.has(t)) {
            const [a, b] = mathPair(t, () => scalar())
            return (i) => paired(t, a(i), b(i))
          }
          if (drawingCalls.has(t))
            problem('Full-sample drawing functions cannot run inside fold or CompoundValue.')
          if (t !== 'isnan' && t !== 'isinfinite' && !math.has(t))
            problem('Define this study before fold or CompoundValue.')
          const a = single(unarySlot(t), scalar)
          return (i) => unary(t, a(i))
        }
        const local = locals.get(t)
        if (local) return local
        const series = t === self?.name ? self.values : vars.get(t)
        if (!series) problem('Use a previously defined series or a past value.')
        let lag = 0
        if (accept('[')) {
          lag = period()
          expect(']')
        }
        if (t === self?.name && (!lag || lag > self.n))
          problem('Use a past offset covered by the CompoundValue seed.')
        const data = guard.read(series)
        return (i) => (i >= lag ? data[i - lag] : NaN)
      }
      function scalar(min = 1): Scalar {
        let a = leaf()
        while (true) {
          const priority = operators.get(peek())
          if (!priority || priority < min) return a
          let op = take()
          const left = a
          if (op === 'crosses' || op === 'within')
            problem('Define this condition before fold or CompoundValue.')
          if (op === 'between') {
            const lo = scalar(priority + 1)
            expect('and')
            const hi = scalar(priority + 1)
            a = (i) => {
              const v = left(i),
                l = lo(i),
                h = hi(i)
              return Number.isFinite(v) && Number.isFinite(l) && Number.isFinite(h)
                ? +(l <= v && v <= h)
                : NaN
            }
            continue
          }
          if (op === 'is' && (peek() === 'true' || peek() === 'false')) {
            const truth = take() === 'true'
            a = (i) => {
              const v = left(i)
              return Number.isFinite(v) ? +(!!v === truth) : NaN
            }
            continue
          }
          if (op === 'is') op = comparison()
          if (op === 'equals') op = '=='
          const b = scalar(priority + 1)
          a = (i) => expressionValue(binary(op, left(i), b(i)))
        }
      }
      return scalar()
    }
    function localName() {
      const name = take()
      if (
        !/^[a-z][a-z0-9_]{0,23}$/.test(name) ||
        reserved.has(name) ||
        localKeywords.has(name) ||
        name === target ||
        vars.has(name) ||
        methods.has(name)
      )
        problem('Choose a new local fold name.')
      return name
    }
    function fold(): Series {
      if (inFold) problem('Define nested calculations as separate folds.')
      inFold = true
      const index = localName()
      expect('=')
      const first = count()
      expect('to')
      const end = count(251)
      if (end < first || end - first > 250) problem('Use an increasing range of at most 250 fold steps.')
      let k = first,
        acc = 0
      const locals = new Map<string, Scalar>([[index, () => k]])
      let seed: Series | undefined
      if (accept('with')) {
        const accumulator = localName()
        if (accumulator === index) problem('Choose separate fold index and accumulator names.')
        if (accept('=')) seed = expr()
        locals.set(accumulator, () => acc)
      }
      const start = offset
      const condition = accept('while') ? scalarExpression(locals) : undefined
      expect('do')
      const next = scalarExpression(locals)
      inFold = false
      remainingFoldWork -= (end - first) * (offset - start)
      if (remainingFoldWork < 0) problem('Reduce fold lengths or simplify the repeated expressions.')
      const output = constant(NaN)
      for (let i = 0; i < output.length; i++) {
        acc = seed ? seed[i] : 0
        for (k = first; k < end; k++) {
          if (condition) {
            const proceed = condition(i)
            if (!Number.isFinite(proceed)) {
              acc = NaN
              break
            }
            if (!proceed) break
          }
          acc = bounded(next(i))
        }
        output[i] = bounded(acc)
      }
      return output
    }
    function compound(name: string) {
      expect('compoundvalue')
      expect('(')
      const n = period()
      expect(',')
      const values = constant(NaN)
      const calculate = scalarExpression(new Map(), { name, values, n })
      expect(',')
      const seed = expr()
      expect(')')
      for (let i = 0; i < bars.length; i++) values[i] = bounded(i < n ? seed[i] : calculate(i))
      return values
    }
    // Validate static input relationships even with no sample. A failed
    // assertion must leave the previous run and saved settings untouched.
    function assertion(minimum = 1): number {
      const read = () => (flags.has(peek()) ? flags.get(take())! : constantMath())
      let value = read()
      if (['>', '>=', '<', '<=', '==', '!='].includes(peek())) value = binary(take(), value, read())
      while (peek() === 'and' || peek() === 'or') {
        const precedence = operators.get(peek())!
        if (precedence < minimum) break
        value = binary(take(), value, assertion(precedence + 1))
      }
      return value
    }
    function addOrder() {
      if (signals === 'local') problem('Choose AddOrder pairs or enter and exit.')
      signals = 'addorder'
      expect('(')
      if (peek() === 'type' && peek(1) === '=') offset += 2
      expect('ordertype')
      expect('.')
      const kind = take()
      if (!['buy_to_open', 'sell_to_close', 'sell_to_open', 'buy_to_close'].includes(kind))
        problem('Choose an explicit BUY_TO_OPEN, SELL_TO_CLOSE, SELL_TO_OPEN or BUY_TO_CLOSE order.')
      const name = kind.endsWith('open') ? 'enter' : 'exit'
      const side = kind === 'buy_to_open' || kind === 'sell_to_close' ? 'long' : 'short'
      if (result[name] || (result.side && result.side !== side))
        problem('Use one matching entry and exit pair.')
      expect(',')
      if (peek() === 'condition' && peek(1) === '=') offset += 2
      const condition = expr()
      let size: number | undefined
      if (accept(',')) {
        // A marker for the simulator’s next available opening fill. The
        // expression evaluator itself never accepts a negative offset.
        let withSize = peek() === 'tradesize'
        if (!withSize) {
          if (accept('price')) expect('=')
          for (const token of ['open', '[', '-', '1', ']']) expect(token)
          withSize = accept(',')
        }
        if (withSize) {
          if (accept('tradesize')) expect('=')
          const token = take()
          size = inputs.get(token) ?? number(token)
          if (!Number.isSafeInteger(size) || size < 1 || size > 1000000)
            problem('Use 1 to 1,000,000 whole shares.')
        }
      }
      expect(')')
      if (result.side && size !== result.fixedShares) problem('Both orders need the same trade size.')
      result.side = side
      if (size !== undefined) result.fixedShares = size
      result[name] = condition
    }
    function alertCall() {
      // A declaration produces a causal series only. Local monitoring requires a
      // separate action for each rule. Parsing, charting and replay stay silent.
      if ((result.alerts?.length ?? 0) >= 4) problem('Use at most four Alert calls.')
      expect('(')
      if (peek() === 'condition' && peek(1) === '=') offset += 2
      const condition = expr()
      expect(',')
      if (peek() === 'text' && peek(1) === '=') offset += 2
      const token = take()
      if (!token.startsWith('"')) problem('Use a quoted message for Alert.')
      const text = literal(token).trim()
      if (!text.length || text.length > 80 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text))
        problem('Use 1 to 80 printable characters on one line for Alert.')
      let frequency: ScriptAlert['frequency'] = 'Once'
      let sound: AlertSound = 'NoSound'
      if (accept(',')) {
        if (peek() === 'alert' && peek(1) === 'type' && peek(2) === '=') offset += 3
        if (peek() === 'alerttype' && peek(1) === '=') offset += 2
        if (!(peek() === 'sound' && peek(1) === '=')) {
          expect('alert')
          expect('.')
          const mode = take()
          if (mode !== 'once' && mode !== 'bar')
            problem('Use Alert.ONCE or Alert.BAR. This desk monitors completed bars only.')
          frequency = mode === 'bar' ? 'Bar' : 'Once'
          if (peek() !== ')') {
            expect(',')
            if (peek() === ')') problem('Choose an Alert sound or remove the comma.')
          }
        }
        if (peek() !== ')') {
          if (peek() === 'sound' && peek(1) === '=') offset += 2
          expect('sound')
          expect('.')
          const key = take()
          sound =
            alertSounds.find((item) => item.toLowerCase() === key) ??
            problem('Use Sound.NoSound, Bell, Ding, Ring or Chimes.')
        }
      }
      expect(')')
      const values = condition.map((n) => (Number.isFinite(n) ? Number(n !== 0) : NaN))
      const alerts = (result.alerts ??= [])
      alerts.push({ text, sound, frequency, values })
    }
    while (peek()) {
      const action = take()
      if (action === 'alert' && peek() === '(') {
        alertCall()
        if (peek()) expect(';')
        continue
      }
      if (peek() === '.' || displayCommands.has(action)) {
        const renderer = display({
          peek,
          take,
          accept,
          expect,
          problem,
          series: expr,
          patternLength: period,
          numeric: constantMath,
          slots,
          ifCall,
        })
        drawing = true
        if (accept('.')) {
          const plot = result.plots.find((p) => p.name === action)
          if (!plot) problem('Apply styling to a previously declared plot.')
          renderer.plotStyle(plot, take())
        } else renderer.decoration(action)
        drawing = false
        if (peek()) expect(';')
        continue
      }
      if (!declarations.has(action)) problem('Start with input, def, plot, enter or exit.')
      if (action === 'assert') {
        expect('(')
        const condition = assertion()
        let why = 'Assertion failed.'
        if (accept(',')) {
          const message = take()
          if (!message.startsWith('"')) problem('Use quoted text as the assertion message.')
          why = literal(message).trim() || why
        }
        expect(')')
        if (!Number.isFinite(condition) || !condition) problem(why)
        if (peek()) expect(';')
        continue
      }
      if (action === 'addorder') {
        addOrder()
        if (peek()) expect(';')
        continue
      }
      if (action === 'declare') {
        const pane = take()
        if (
          result.pane ||
          result.alerts ||
          result.display ||
          signals ||
          vars.size !== fields.length ||
          methods.size ||
          (pane !== 'lower' && pane !== 'upper')
        )
          problem('Use declare lower or declare upper once at the start.')
        result.pane = pane
        if (peek()) expect(';')
        continue
      }
      const signal = action === 'enter' || action === 'exit'
      if (signal) {
        if (signals === 'addorder') problem('Choose AddOrder pairs or enter and exit.')
        signals = 'local'
      }
      const name = signal ? action : take()
      target = name
      if (
        !/^[a-z][a-z0-9_]{0,23}$/.test(name) ||
        vars.has(name) ||
        methods.has(name) ||
        (!signal && reserved.has(name))
      )
        problem('Use a new name of up to 24 characters.')
      expect('=')
      if (action === 'input' && peek() === 'averagetype') {
        methods.set(name, averageType())
        if (peek()) expect(';')
        continue
      }
      const recurse = !signal && action !== 'input' && peek() === 'compoundvalue'
      if (action === 'rec' && !recurse) problem('Use CompoundValue to seed a recurrence.')
      const value = action === 'input' ? input(name) : recurse ? compound(name) : expr()
      if (peek()) expect(';')
      vars.set(name, value)
      if (action === 'plot') {
        if (result.plots.length >= 3) problem('Use at most three plots.')
        result.plots.push({ name, values: value })
      }
      if (action === 'enter' || action === 'exit') result[action] = value
    }
  }
  if (!!result.enter !== !!result.exit)
    throw Error(
      signals === 'addorder'
        ? 'Add a matching AddOrder entry and exit.'
        : 'Add both enter and exit signals.',
    )
  if (!result.enter && !result.plots.length && !result.display && !result.alerts)
    throw Error('Add a plot, a drawing or a pair of enter and exit signals.')
  return result
}
