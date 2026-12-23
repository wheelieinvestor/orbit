import { validDate } from '../../shared/economy.ts'

export type LocalSeries = {
  id: string
  name: string
  unit: string
  category: string
  rows: { date: string; value: number | null }[]
}

export const economicFileBytes = 4 * 1024 * 1024
const maxSeries = 24
const maxCells = 120000
const maxRows = 25000

// A strict single-line CSV dialect. Never execute formulas, parse a URL,
// infer a date format, silently coerce an empty field to zero or use HTML.
function fields(line: string, n: number) {
  const bad = () => {
    throw Error('Check the CSV quoting on line ' + n + '.')
  }
  const cells: string[] = []
  if (line.length > 8192) throw Error('CSV line ' + n + ' is too long.')
  let i = 0
  while (i <= line.length) {
    let cell = ''
    if (line[i] === '"') {
      i++
      while (i < line.length) {
        if (line[i] === '"') {
          if (line[i + 1] !== '"') break
          i++
        }
        cell += line[i++]
      }
      if (line[i++] !== '"' || (i < line.length && line[i] !== ',')) bad()
    } else {
      while (i < line.length && line[i] !== ',') {
        if (line[i] === '"') bad()
        cell += line[i++]
      }
    }
    cells.push(cell.trim())
    if (cells.length > maxSeries + 1) throw Error('Choose at most 24 data columns.')
    i++
  }
  return cells
}
function clean(label: string, max: number) {
  const text = label.trim()
  if (text.length > max || /^[=+@-]/.test(text) || /[\p{Cc}\p{Cf}<>]/u.test(text))
    throw Error('Use plain labels without formulas, markup or hidden characters.')
  return text
}
function descriptor(header: string): Omit<LocalSeries, 'rows'> {
  const fields = header.split('|')
  const [code, title = '', unit = '', category = ''] = fields
  const id = code.trim().toUpperCase()
  if (
    fields.length > 4 ||
    !/^[A-Z0-9][A-Z0-9_.:-]{0,39}$/.test(id) ||
    /^(DATE|OBSERVATION_DATE)$/.test(id)
  )
    throw Error('Each column needs a short series code. Use CODE or CODE|Name|Unit|Category.')
  return { id, name: clean(title, 80) || id, unit: clean(unit, 30), category: clean(category, 40) }
}
function numeric(text: string, line: number, id: string) {
  if (/^(?:|\.|NA|N\/A)$/i.test(text)) return null
  const n = Number(text)
  if (
    text.length > 48 ||
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d{1,3})?$/i.test(text) ||
    !Number.isFinite(n) ||
    Math.abs(n) > 1e15 ||
    (Math.abs(n) < 1e-12 && /[1-9]/.test(text.split(/e/i)[0])) ||
    text
      .split(/e/i)[0]
      .replace(/[.+-]/g, '')
      .replace(/^0+|0+$/g, '').length > 15
  )
    throw Error('Invalid number or unsupported precision for ' + id + ' on line ' + line + '.')
  return n
}
export function parseEconomicCsv(text: string): LocalSeries[] {
  if (text.length > economicFileBytes) throw Error('Choose a CSV up to 4 MiB.')
  const lines = text
    .replace(/^\uFEFF/, '')
    .trimEnd()
    .split(/\r\n?|\n/, maxRows + 2)
  if (lines.length < 2 || lines.length > maxRows + 1)
    throw Error('Use a header and 1 to 25,000 observation dates.')
  const [date, ...labels] = fields(lines[0], 1)
  if (!/^(date|observation_date)$/i.test(date) || !labels.length)
    throw Error('Start the file with date or observation_date followed by one column per series.')
  const series: LocalSeries[] = labels.map((label) => ({ ...descriptor(label), rows: [] }))
  if (new Set(series.map((s) => s.id)).size !== series.length)
    throw Error('Each series code must be unique, ignoring case.')
  if ((lines.length - 1) * series.length > maxCells) throw Error('Choose at most 120,000 data cells.')
  const seen = new Set<string>()
  for (let i = 1; i < lines.length; i++) {
    const [day, ...values] = fields(lines[i], i + 1)
    if (values.length !== series.length) throw Error('Wrong column count on line ' + (i + 1) + '.')
    if (!validDate(day) || day < '1902-01-01' || seen.has(day))
      throw Error('Use unique YYYY-MM-DD dates from 1902 onward. Check line ' + (i + 1) + '.')
    seen.add(day)
    series.forEach((s, j) => s.rows.push({ date: day, value: numeric(values[j], i + 1, s.id) }))
  }
  for (const s of series) {
    if (!s.rows.some((r) => r.value !== null)) throw Error('No reported numbers in ' + s.id + '.')
    s.rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  }
  return series
}

// Reviewed imports are atomic. Replacing a code replaces its entire history.
export function mergeEconomicSeries(
  existing: LocalSeries[],
  additions: LocalSeries[],
  replace: boolean,
) {
  const next = new Map(existing.map((s) => [s.id, s]))
  for (const s of additions) {
    if (next.has(s.id) && !replace) throw Error('Confirm before replacing a series with the same code.')
    next.set(s.id, {
      ...s,
      name: clean(s.name, 80) || s.id,
      unit: clean(s.unit, 30),
      category: clean(s.category, 40),
    })
  }
  const combined = [...next.values()]
  if (combined.length > maxSeries || combined.reduce((n, s) => n + s.rows.length, 0) > maxCells)
    throw Error(
      'The library holds 24 series and 120,000 data cells. Remove a series or use fewer columns.',
    )
  return combined
}
export function findSeries(all: LocalSeries[], text: string, category: string) {
  const terms = text.trim().toLowerCase().split(/\s+/)
  return all.filter((s) => {
    if (category && s.category !== category) return false
    const label = [s.id, s.name, s.unit, s.category].join(' ').toLowerCase()
    return terms.every((word) => label.includes(word))
  })
}
