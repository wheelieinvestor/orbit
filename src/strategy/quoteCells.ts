import type { Study } from './script.ts'
import { ink } from './studyDisplay.ts'

export interface QuoteCell {
  value: number | string
  text: string
  style?: { color: string; backgroundColor: string }
}
export interface CustomQuote {
  label: string
  textOutput: boolean
  values: ReadonlyMap<string, QuoteCell | null>
}
export type QuoteChoice = { kind: 'plot'; index: number; digits?: number } | { kind: 'label' }

export function quoteOutputs(study: Study) {
  const names = study.plots.map((p) => p.name)
  if (study.display?.hasLabels) names.push('First visible label')
  return names
}
const auto = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 })
const fixed = Array.from(
  { length: 9 },
  (_, digits) =>
    new Intl.NumberFormat('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }),
)

function rgb(color: string) {
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
}
function luminance(components: number[]) {
  const values = components
    .map((v) => v / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2]
}
function hex(color?: string) {
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : undefined
}

// Allow only parser-generated opaque RGB. Give a foreground rule a known
// canvas even on heat-map tiles. Preserve its hue when contrast needs help.
export function quoteColors(foreground?: string, background?: string): QuoteCell['style'] {
  const requested = hex(foreground),
    fill = hex(background)
  if (!requested && !fill) return undefined
  const backgroundColor = fill ?? '#191919'
  const fallback = ink(backgroundColor)
  if (!requested) return { color: fallback, backgroundColor }
  const text = rgb(requested)
  const bg = luminance(rgb(backgroundColor))
  const endpoint = fallback === '#fff' ? 255 : 0
  for (let n = 0; n < 16; n++) {
    const shade = text.map((v) => Math.round(v + ((endpoint - v) * n) / 16))
    const fg = luminance(shade)
    if ((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) >= 4.5) {
      const color =
        n === 0 ? requested : '#' + shade.map((v) => v.toString(16).padStart(2, '0')).join('')
      return { color, backgroundColor }
    }
  }
  return { color: fallback, backgroundColor }
}

// Consume the existing study exactly once, at the last completed bar only.
// No price plot may stand in for a hidden label or a missing computed value.
export function quoteCell(study: Study, last: number, choice: QuoteChoice): QuoteCell | null {
  if (!Number.isSafeInteger(last) || last < 0) return null
  const fill = study.display?.background
  if (choice.kind === 'label') {
    const label = study.display?.quoteLabel
    const value = label?.text.replace(/\s+/g, ' ').trim()
    if (!value) return null
    return { value, text: value, style: quoteColors(label?.color, fill) }
  }
  const plot = study.plots[choice.index]
  const value = plot?.values[last]
  if (!plot || !Number.isFinite(value)) return null
  const fmt = choice.digits === undefined ? auto : (fixed[choice.digits] ?? auto)
  return {
    value,
    text: fmt.format(value),
    style: quoteColors(plot.valueColor?.(last) ?? plot.color, fill),
  }
}

// The export contract only permits finite numeric results. Display labels,
// including user-defined headings and formatted number strings, stay in the UI.
export function exportQuoteNumbers(column?: CustomQuote) {
  if (!column || column.textOutput) return undefined
  const result = new Map<string, number | null>()
  for (const [symbol, cell] of column.values) {
    const value = cell?.value
    result.set(symbol, typeof value === 'number' && Number.isFinite(value) ? value : null)
  }
  return result
}
