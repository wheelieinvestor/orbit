// All scalar operations share the same finite range and missing-value semantics.
export const bounded = (n: number) => (Number.isFinite(n) && Math.abs(n) <= 1e30 ? n : NaN)
export const infinite = (n: number) => n === Infinity || n === -Infinity
// Only a transient expression can retain a signed infinity for IsInfinite.
// All numeric consumers, plots and signals still see a missing observation.
export const expressionValue = (n: number) => (infinite(n) ? n : bounded(n))
export function expressionMemory() {
  const origins = new WeakMap<Float64Array, Float64Array>()
  return {
    keep(values: Float64Array) {
      if (!values.includes(Infinity) && !values.includes(-Infinity)) return values
      const finite = values.map(bounded)
      origins.set(finite, values)
      return finite
    },
    read: (values: Float64Array) => origins.get(values) ?? values,
  }
}
export const math = new Map<string, (x: number) => number>([
  ['absvalue', Math.abs],
  ['sqrt', Math.sqrt],
  ['sqr', (x) => x * x],
  ['log', Math.log],
  ['lg', Math.log10],
  ['sign', Math.sign],
  ['exp', Math.exp],
  ['floor', Math.floor],
  ['ceil', Math.ceil],
  ['sin', Math.sin],
  ['cos', Math.cos],
  ['tan', Math.tan],
  ['atan', Math.atan],
  ['asin', Math.asin],
  ['acos', Math.acos],
])
export function unarySlot(fn: string) {
  if (fn === 'sin' || fn === 'cos' || fn === 'tan') return 'angle'
  if (fn === 'lg' || fn === 'log' || fn === 'exp' || fn === 'sign') return 'number'
  return 'value'
}
export function unary(fn: string, v: number) {
  if (fn === 'isinfinite') return +infinite(v)
  if (fn === 'isnan') return +!Number.isFinite(v)
  if (!Number.isFinite(v)) return NaN
  return expressionValue(math.get(fn)!(v))
}
export const pair = new Map<string, (x: number, y: number) => number>([
  ['min', Math.min],
  ['max', Math.max],
  ['power', Math.pow],
])
export function paired(fn: string, x: number, y: number) {
  return Number.isFinite(x) && Number.isFinite(y) ? expressionValue(pair.get(fn)!(x, y)) : NaN
}
