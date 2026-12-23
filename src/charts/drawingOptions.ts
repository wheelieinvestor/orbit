import { readStroke, type Stroke } from './studyLines.ts'

// Only these seven two-anchor tools use the shared path and editing model.
export const projectionNames = {
  quadrant: 'Quadrant lines',
  fibArcs: 'Fibonacci arcs',
  fibFans: 'Fibonacci fans',
  fibSpiral: 'Fibonacci spiral',
  timeSeries: 'Fibonacci time series',
  regressionLine: 'Regression line',
  gannFans: 'Gann fans',
} as const
export type Projection = keyof typeof projectionNames
export const isProjection = (type: string): type is Projection => Object.hasOwn(projectionNames, type)

export type Curve = { value: number; time?: number; hidden?: true; stroke?: Stroke }
export type ProjectionOptions = {
  curves?: Curve[]
  extendLeft?: true
  caption?: 'left' | 'right' | 'off'
  turns?: number
  growth?: number
  counterclockwise?: true
}
export const maxCurves = 12
export const maxTurns = 6
const coefficients = (levels: number[]): Curve[] => levels.map((value) => ({ value }))
const presets = {
  quadrant: coefficients([1, 0.75, 0.5, 0.25, 0]),
  fibArcs: coefficients([0.382, 0.5, 0.618]),
  fibFans: coefficients([0, 0.382, 0.5, 0.618]),
  gannFans: [8, 4, 3, 2, 1, -2, -3, -4, -8].map((n) =>
    n > 0 ? { time: 1, value: n } : { time: -n, value: 1 },
  ),
}
export type CurveKind = keyof typeof presets
export const hasCurves = (type: string): type is CurveKind => Object.hasOwn(presets, type)
export const defaultCurves = (type: CurveKind): Curve[] => presets[type].map((row) => ({ ...row }))
export const curveText = (curve: Curve) =>
  curve.time ? curve.time + ':' + curve.value : Math.round(curve.value * 10000) / 100 + '%'

export function readCurves(type: CurveKind, rows: unknown): Curve[] | null {
  if (!Array.isArray(rows) || !rows.length || rows.length > maxCurves) return null
  const clean: Curve[] = []
  const seen = new Set<number>()
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return null
    const { value, time } = row
    if (!Number.isFinite(value)) return null
    const curve: Curve = { value }
    if (type === 'gannFans') {
      // The numerator measures time. Price changes by the denominator.
      if (![time, value].every((n) => Number.isInteger(n) && n >= 1 && n <= 64)) return null
      curve.time = time
    } else if (type === 'fibArcs' ? value < 0.001 || value > 8 : value < 0 || value > 1) return null
    const key = value / (curve.time ?? 1)
    if (seen.has(key)) return null
    seen.add(key)
    if (row.hidden === true) curve.hidden = true
    const stroke = readStroke(row.stroke)
    if (stroke) curve.stroke = stroke
    clean.push(curve)
  }
  return clean.some((row) => !row.hidden) ? clean : null
}

export function projectionOptions(type: Projection, raw: ProjectionOptions) {
  const options: ProjectionOptions = {}
  if (type === 'quadrant' || type === 'regressionLine') {
    if (raw.extendLeft === true) options.extendLeft = true
  }
  if (type !== 'fibSpiral' && ['left', 'right', 'off'].includes(raw.caption ?? ''))
    options.caption = raw.caption
  if (hasCurves(type) && raw.curves !== undefined) {
    const curves = readCurves(type, raw.curves)
    if (!curves) return null
    options.curves = curves
  }
  if (type === 'fibSpiral') {
    const { growth, turns } = raw
    if (turns !== undefined) {
      if (!Number.isInteger(turns) || turns < 1 || turns > maxTurns) return null
      options.turns = turns
    }
    if (growth !== undefined) {
      if (!Number.isFinite(growth) || growth < 1.01 || growth > 3) return null
      options.growth = growth
    }
    if (raw.counterclockwise === true) options.counterclockwise = true
  }
  return options
}
