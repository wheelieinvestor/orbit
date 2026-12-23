import type { Num } from './indicatorMath.ts'

// Recenter every least-squares fit at its last observation to retain small
// changes at high absolute prices. The fit at index i can only see i and earlier.
export function regressionWindow(c: Num, n: number, distance: 'rms' | 'maximum' | 'none' = 'rms') {
  const center = (n - 1) / 2,
    sumSquares = (n * (n * n - 1)) / 12
  const end: Num = [],
    slopes: Num = []
  const error = c.map((v, i) => {
    if (i < n - 1) {
      end.push(NaN)
      slopes.push(NaN)
      return NaN
    }
    let sum = 0,
      cross = 0
    for (let k = 0; k < n; k++) {
      const y = c[i - k] - v
      sum += y
      cross += y * (center - k)
    }
    const slope = cross / sumSquares,
      intercept = sum / n + center * slope
    end.push(v + intercept)
    slopes.push(slope)
    if (distance === 'none') return NaN
    let width = 0
    if (distance === 'maximum') {
      for (let k = 0; k < n; k++) width = Math.max(width, Math.abs(c[i - k] - v - intercept + slope * k))
      return width
    }
    for (let k = 0; k < n; k++) width += (c[i - k] - v - intercept + slope * k) ** 2
    return Math.sqrt(width / n)
  })
  return { end, error, slopes }
}
