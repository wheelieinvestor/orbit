import type { Study, PlotStroke } from './script.ts'
import { plotColors } from './plotColors.ts'

// Rendering is the only consumer of display values. These are never variable
// names, scalar inputs, broker payloads, CSS strings, executable code or markup.
type Series = Float64Array
type ReadText = (i: number) => string
type ReadColor = (i: number) => string | undefined
type Pattern = NonNullable<PlotStroke['pattern']>
type Plot = Study['plots'][number]
const patterns = new Map<string, Pattern>([
  ['firm', 'Solid'],
  ['points', 'Dotted'],
  ['short_dash', 'Dashed'],
  ['medium_dash', 'SparseDotted'],
  ['long_dash', 'LargeDashed'],
])
const paint = [
  'line',
  'points',
  'squares',
  'triangles',
  'line_vs_points',
  'line_vs_squares',
  'line_vs_triangles',
  'histogram',
  'dashes',
  'arrow_up',
  'arrow_down',
  'boolean_arrow_up',
  'boolean_arrow_down',
] as const
const fonts = new Map([
  ['small', 11],
  ['medium', 12],
  ['large', 14],
  ['larger', 16],
  ['very_large', 18],
  ['x_large', 20],
])
const corners = ['top_left', 'top_right', 'bottom_left', 'bottom_right'] as const
const styles = ['bar', 'candle', 'candle_trend', 'heikin_ashi', 'line', 'area'] as const
const palette = [
  '#efbf47',
  '#ae8bf5',
  '#44beba',
  '#5fa9ff',
  '#ff8976',
  '#a9db71',
  '#fab2da',
  '#86d9ff',
  '#d67cfd',
  '#e0e0e0',
]
const readers = new Set(['asdollars', 'aspercent', 'astext', 'concat'])
const methods = new Set([
  'setlineweight',
  'setstyle',
  'setdefaultcolor',
  'hide',
  'hidetitle',
  'hidebubble',
  'sethiding',
  'setpaintingstrategy',
  'definecolor',
  'assignvaluecolor',
  'assignnormgradientcolor',
  'enableapproximation',
])
export const displayMethods = (s: string) => methods.has(s)
export const displayCommands = new Set([
  'addlabel',
  'addcloud',
  'addverticalline',
  'addchartbubble',
  'assignpricecolor',
  'assignbackgroundcolor',
  'defineglobalcolor',
  'hidepriceplot',
  'setcharttype',
])
export const textStart = (s: string) => s.startsWith('"') || readers.has(s)
export interface PlotDisplay {
  approximate?: boolean
  hidden?: boolean
  hideTitle?: boolean
  hideBubble?: boolean
  painting?: (typeof paint)[number]
  valueColor?: ReadColor
}
export interface StudyLabel {
  text: string
  color: string
  location: (typeof corners)[number]
  size: number
  own: boolean
}
export interface StudyCloud {
  first: Series
  second: Series
  above: string
  below: string
  border: boolean
}
export type StudyMarker = {
  visible: Series
  text: ReadText
  color: ReadColor
} & ({ kind: 'bubble'; price: Series; up: Series } | { kind: 'line'; stroke: Pattern })
export interface StudyDisplay {
  chartType?: (typeof styles)[number]
  hasLabels?: boolean
  // Only the first visible label can supply the single text output of a
  // custom column. Chart-only defaults and unavailable numbers stay separate.
  quoteLabel?: { text: string; color?: string }
  labels: StudyLabel[]
  clouds: StudyCloud[]
  markers: StudyMarker[]
  priceColor?: ReadColor
  background?: string
  hidePrice?: boolean
}
export interface DisplayParser {
  peek: (ahead?: number) => string
  take: () => string
  expect: (token: string) => void
  accept: (token: string) => boolean
  series: () => Series
  patternLength: () => number
  numeric: () => number
  problem: (s: string) => never
  slots: (names: string[], read: (key: string) => void) => void
  ifCall: () => boolean
}

// One-pass tokenizer, preserving case and # inside quoted labels only. A
// malformed literal cannot consume later lines or bypass the token budget.
export function displayTokens(raw: string, line: number) {
  const tokens: string[] = []
  const pattern =
    /"(?:[^"\\\r\n]|\\["\\n])*"|[a-zA-Z_]\w*|\d+(?:\.\d+)?|\.\d+|<=|>=|==|!=|<>|&&|\|\||\S/g
  for (const match of raw.matchAll(pattern)) {
    const token = match[0]
    if (token === '#') break
    if (token === '"')
      throw Error(
        'Line ' +
          line +
          ' · Check quotes and escapes. Use \\" for a quote, \\\\ for a backslash or \\n for a break.',
      )
    if (token[0] === '"') {
      if (token.length > 162 || /[\p{Cc}\p{Cf}]/u.test(token))
        throw Error('Line ' + line + ' · Use up to 160 printable characters per text literal.')
      tokens.push(token)
    } else tokens.push(token.toLowerCase())
  }
  return tokens
}
export const literal = (s: string) =>
  s.slice(1, -1).replace(/\\(["\\n])/g, (_, v) => (v === 'n' ? '\n' : v))
export const namedSlot = (s: string) =>
  s.startsWith('"') ? literal(s).toLowerCase().replaceAll(' ', '') : s
const dollar = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 2 })
const fixedFormats = Array.from(
  { length: 9 },
  (_, digits) =>
    new Intl.NumberFormat('en-US', {
      useGrouping: false,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }),
)
const price2 = fixedFormats[2],
  price3 = fixedFormats[3]
const formats = new Map([
  ['dollar', dollar],
  ['two_decimal_places', price2],
  ['three_decimal_places', price3],
])
const defaultRed = plotColors.get('red')!
const yes = (v: number) => Number.isFinite(v) && v !== 0
const clip = (s: string) => (s.length > 160 ? s.slice(0, 159) + '…' : s)
const builtIn = (idx: number) => palette[Math.abs(idx) % 10]

// Center the gradient at zero. The extrema queues grow with the available
// history, so early colors need no backfill or lookahead. Limit the number
// of distinct SVG stroke groups to 33 per gradient.
function gradient(values: Series, length: number, lo: string, hi: string): ReadColor {
  const stops = Array.from({ length: 33 }, (_, i) => {
    const rgb = [1, 3, 5].map((offset) => {
      const a = parseInt(lo.slice(offset, offset + 2), 16),
        b = parseInt(hi.slice(offset, offset + 2), 16)
      return Math.round(a + ((b - a) * i) / 32)
        .toString(16)
        .padStart(2, '0')
    })
    return '#' + rgb.join('').toUpperCase()
  })
  const upper: number[] = [],
    lower: number[] = []
  let a = 0,
    b = 0
  const colors = values.map((value, i) => {
    if (upper[a] <= i - length) a++
    if (lower[b] <= i - length) b++
    if (!Number.isFinite(value)) return NaN
    while (upper.length > a && values[upper.at(-1)!] <= value) upper.pop()
    while (lower.length > b && values[lower.at(-1)!] >= value) lower.pop()
    upper.push(i)
    lower.push(i)
    const strength = value > 0 ? value / values[upper[a]] : value < 0 ? -value / values[lower[b]] : 0
    return 16 + Math.round(strength * 16)
  })
  return (i) => stops[colors[i]]
}

export function displayParser(result: Study, count: number) {
  const globalColors = new Map<string, string>()
  const definitions = new Map<Plot, Map<string, string>>()
  let labels = 0,
    backgroundSet = false
  let missingText = false
  function unavailable() {
    missingText = true
    return 'N/A'
  }
  function display() {
    return (result.display ??= { labels: [], clouds: [], markers: [] })
  }
  return function context(p: DisplayParser) {
    const { expect, take, accept, peek, series, slots, numeric } = p
    const problem: DisplayParser['problem'] = p.problem
    function tokenTitle() {
      const s = take()
      if (!s.startsWith('"')) problem('Supply a quoted color name.')
      const title = literal(s)
      if (!title.trim() || title.length > 40 || title.includes('\n'))
        problem('Use a color name of 1 to 40 characters.')
      return title
    }
    function nameColor(map: Map<string, string>) {
      const key = tokenTitle()
      if (map.has(key)) problem('Define each color once.')
      expect(',')
      map.set(key, fixedColor())
    }
    function paletteColor() {
      expect('(')
      const index = peek() === ')' ? 0 : numeric()
      expect(')')
      if (!Number.isSafeInteger(index)) problem('Choose a whole color index.')
      return builtIn(index)
    }
    function fixedColor() {
      if (accept('createcolor')) {
        expect('(')
        const rgb = new Map<string, string>()
        slots(['red', 'green', 'blue'], (name) => {
          const component = numeric()
          if (!Number.isInteger(component) || component < 0 || component > 255)
            problem('Use whole color components from 0 to 255.')
          rgb.set(name, component.toString(16).padStart(2, '0'))
        })
        if (rgb.size !== 3) problem('Supply red, green and blue.')
        return (
          '#' +
          ['red', 'green', 'blue']
            .map((k) => rgb.get(k))
            .join('')
            .toUpperCase()
        )
      }
      if (accept('getcolor')) return paletteColor()
      if (accept('globalcolor')) {
        expect('(')
        const name = tokenTitle()
        expect(')')
        return globalColors.get(name) ?? problem('Define this global color first.')
      }
      if (accept('color')) {
        expect('.')
        return plotColors.get(take()) ?? problem('Choose a supported Color constant.')
      }
      const plot = result.plots.find((v) => v.name === peek())
      if (!plot) problem('Choose a supported Color constant or a declared color.')
      take()
      expect('.')
      expect('color')
      expect('(')
      const name = tokenTitle()
      expect(')')
      return definitions.get(plot)?.get(name) ?? problem('Define this plot color first.')
    }
    function color(depth = 0): ReadColor {
      if (depth > 5) problem('Use fewer nested color conditions.')
      if (accept('if')) {
        const visible = series()
        expect('then')
        const a = color(depth + 1)
        expect('else')
        const b = color(depth + 1)
        return (i) => (Number.isFinite(visible[i]) ? (visible[i] ? a(i) : b(i)) : undefined)
      }
      if (peek() === 'color' && peek(1) === '.' && peek(2) === 'current') {
        take()
        take()
        take()
        return () => undefined
      }
      if (peek(1) === '.' && peek(2) === 'takevaluecolor') {
        const plot = result.plots.find((v) => v.name === peek())
        if (!plot) problem('Use a previously declared plot for TakeValueColor.')
        take()
        take()
        take()
        expect('(')
        expect(')')
        // Bind the prior color function once, before assigning a new one.
        const read = plot.valueColor
        const base = plot.color ?? palette[result.plots.indexOf(plot)]
        return (i) => read?.(i) ?? base
      }
      const value = fixedColor()
      return () => value
    }
    function curve() {
      expect('curve')
      expect('.')
      return patterns.get(take()) ?? problem('Choose a supported Curve constant.')
    }
    function message(depth = 0): ReadText {
      if (depth > 8) problem('Use fewer nested text calls.')
      const parts: ReadText[] = []
      do {
        if (parts.length >= 16) problem('Use at most 16 text parts per expression.')
        if (peek().startsWith('"')) {
          const value = literal(take())
          parts.push(() => value)
        } else if (peek() === 'if' && !p.ifCall()) {
          take()
          const condition = series()
          expect('then')
          const a = message(depth + 1)
          expect('else')
          const b = message(depth + 1)
          parts.push((i) =>
            Number.isFinite(condition[i]) ? (condition[i] ? a(i) : b(i)) : unavailable(),
          )
        } else if (accept('concat')) {
          expect('(')
          const a = message(depth + 1)
          expect(',')
          const b = message(depth + 1)
          expect(')')
          parts.push((i) => clip(a(i) + b(i)))
        } else if (readers.has(peek())) {
          const fn = take()
          expect('(')
          let fmt = fn === 'asdollars' ? dollar : fn === 'aspercent' ? percent : price2
          let data: Series | undefined
          slots(fn === 'astext' ? ['value', 'format'] : ['value'], (key) => {
            if (key === 'value') data = series()
            else if (peek().startsWith('"')) {
              // Accept the documented fixed decimal form only. Never pass a
              // user format to a printf implementation or expand its width.
              const match = /^%1\$\.([0-8])f$/.exec(literal(take()))
              if (!match)
                problem('Use a NumberFormat constant or a fixed format from "%1$.0f" to "%1$.8f".')
              fmt = fixedFormats[Number(match[1])]
            } else {
              expect('numberformat')
              expect('.')
              fmt = formats.get(take()) ?? problem('Choose a NumberFormat constant.')
            }
          })
          if (!data) problem('Supply a value to format.')
          const values = data
          parts.push((i) => (Number.isFinite(values[i]) ? fmt.format(values[i]) : unavailable()))
        } else {
          const values = series()
          parts.push((i) =>
            Number.isFinite(values[i]) ? String(Number(values[i].toFixed(4))) : unavailable(),
          )
        }
      } while (accept('+'))
      return (i) => clip(parts.map((f) => f(i)).join(''))
    }
    function decoration(name: string) {
      expect('(')
      if (name === 'defineglobalcolor') {
        nameColor(globalColors)
        expect(')')
        return
      }
      const v = display()
      const last = count - 1
      if (name === 'setcharttype') {
        if (v.chartType) problem('Use SetChartType once.')
        expect('charttype')
        expect('.')
        const style = take()
        v.chartType =
          styles.find((s) => s === style) ??
          problem('Choose ChartType.BAR, CANDLE, CANDLE_TREND, HEIKIN_ASHI, LINE or AREA.')
        expect(')')
        return
      }
      if (name === 'assignbackgroundcolor' || name === 'assignpricecolor') {
        const prices = name === 'assignpricecolor'
        if (prices ? v.priceColor : backgroundSet) problem('Assign each color once.')
        const read = color()
        expect(')')
        if (prices) v.priceColor = read
        else {
          backgroundSet = true
          v.background = read(last)
        }
        return
      }
      if (name === 'hidepriceplot') {
        if (v.hidePrice !== undefined) problem('Use HidePricePlot once.')
        v.hidePrice = peek() === ')' || yes(series()[last])
        expect(')')
        return
      }
      if (name === 'addcloud') {
        if (v.clouds.length >= 3) problem('Use at most three clouds.')
        let first: Series | undefined,
          second: Series | undefined,
          above = plotColors.get('yellow')!,
          below = defaultRed,
          border = false
        slots(['data1', 'data2', 'color1', 'color2', 'showborder'], (key) => {
          if (key === 'data1') first = series()
          else if (key === 'data2') second = series()
          else if (key === 'color1') above = fixedColor()
          else if (key === 'color2') below = fixedColor()
          else if (accept('yes') || accept('true')) border = true
          else if (!accept('no') && !accept('false')) problem('Use yes or no for showBorder.')
        })
        if (!first || !second) problem('Specify both cloud boundaries.')
        v.clouds.push({ first, second, above, below, border })
        return
      }
      const label = name === 'addlabel'
      const bubble = name === 'addchartbubble'
      if (label ? ++labels > 8 : v.markers.length >= 8)
        problem('Use up to eight labels and eight marker rules.')
      let visible: Series | undefined,
        price: Series | undefined,
        up: Series | undefined,
        body: ReadText | undefined
      let read: ReadColor | undefined
      let size = 11,
        own = false,
        location: StudyLabel['location'] = 'top_left',
        stroke: Pattern = 'Dashed'
      slots(
        label
          ? ['visible', 'text', 'color', 'location', 'size', 'rowownership']
          : bubble
            ? ['timecondition', 'pricelocation', 'text', 'color', 'up']
            : ['visible', 'text', 'color', 'stroke'],
        (key) => {
          if (key === 'visible' || key === 'timecondition') visible = series()
          else if (key === 'pricelocation') price = series()
          else if (key === 'up') up = series()
          else if (key === 'text') body = message()
          else if (key === 'color') read = color()
          else if (key === 'stroke') stroke = curve()
          else if (key === 'size') {
            expect('fontsize')
            expect('.')
            size = fonts.get(take()) ?? problem('Choose a supported FontSize constant.')
          } else if (key === 'location') {
            expect('location')
            expect('.')
            const id = take()
            location = corners.find((k) => k === id) ?? problem('Choose a supported Location constant.')
          } else own = yes(series()[last])
        },
      )
      if (!visible || (!body && (label || bubble))) problem('Supply visibility and text.')
      if (label) {
        v.hasLabels = true
        if (last >= 0 && yes(visible[last])) {
          missingText = false
          const text = body!(last),
            color = read?.(last)
          if (!v.labels.length && !missingText) v.quoteLabel = { text, color }
          v.labels.push({ text, size, location, own, color: color ?? defaultRed })
        }
      } else if (bubble) {
        if (!price) problem('Supply a bubble price.')
        v.markers.push({
          kind: 'bubble',
          visible,
          price,
          up: up ?? new Float64Array(count).fill(1),
          text: body!,
          color: read ?? (() => defaultRed),
        })
      } else
        v.markers.push({
          kind: 'line',
          visible,
          text: body ?? (() => ''),
          stroke,
          color: read ?? (() => defaultRed),
        })
    }
    function plotStyle(plot: Plot, method: string) {
      expect('(')
      if (method === 'setdefaultcolor' && !plot.color) plot.color = fixedColor()
      else if (method === 'setlineweight' && !plot.width) {
        const width = p.patternLength()
        if (width > 5) problem('Use a line width from 1 to 5.')
        plot.width = width as PlotStroke['width']
      } else if (method === 'setstyle' && !plot.pattern) plot.pattern = curve()
      else if (method === 'hide' && plot.hidden === undefined) plot.hidden = true
      else if (method === 'hidetitle' && !plot.hideTitle) plot.hideTitle = true
      else if (method === 'hidebubble' && !plot.hideBubble) plot.hideBubble = true
      else if (method === 'sethiding' && plot.hidden === undefined)
        plot.hidden = yes(series()[count - 1])
      else if (method === 'assignvaluecolor' && !plot.valueColor) plot.valueColor = color()
      else if (method === 'enableapproximation' && !plot.approximate) plot.approximate = true
      else if (method === 'assignnormgradientcolor' && !plot.valueColor) {
        const length = p.patternLength()
        expect(',')
        const low = fixedColor()
        expect(',')
        plot.valueColor = gradient(plot.values, length, low, fixedColor())
      } else if (method === 'setpaintingstrategy' && !plot.painting) {
        expect('paintingstrategy')
        expect('.')
        const token = take()
        plot.painting =
          paint.find((n) => n === token) ?? problem('Choose a supported PaintingStrategy constant.')
      } else if (method === 'definecolor') {
        const map = definitions.get(plot) ?? new Map<string, string>()
        nameColor(map)
        definitions.set(plot, map)
      } else problem('Use an available plot method once per plot.')
      expect(')')
    }
    return { decoration, plotStyle }
  }
}

export function ink(color: string) {
  const rgb = [1, 3, 5]
    .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722 > 0.179 ? '#000' : '#fff'
}
