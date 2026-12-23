import { isSymbol } from '../../shared/symbols.ts'

export const maxExpression = 160
export const maxLegs = 8
export type Component = { symbol: string; weight: number }
export type Expression = { text: string; legs: Component[] }
export function tickerText(symbol: string) {
  return symbol.includes('-') ? '[' + symbol + ']' : symbol
}

// Fractions are exact until the complete expression has been simplified. For
// example, combining (A+B)/3 - A/3 must not leave a tiny residual position in A.
type Scalar = { n: bigint; d: bigint }
type Sum = Map<string, Scalar>
type Value = Sum | Scalar
const one: Scalar = { n: 1n, d: 1n }
const abs = (v: bigint) => (v < 0n ? -v : v)
function scalar(n: bigint, d: bigint): Scalar {
  if (!d) throw Error('Division by zero is undefined.')
  if (!n) return { n: 0n, d: 1n }
  if (d < 0n) {
    n = -n
    d = -d
  }
  let a = abs(n),
    b = d
  while (b) {
    const r = a % b
    a = b
    b = r
  }
  if (abs(n) > 1000000n * d) throw Error('Use weights and intermediate values of at most 1,000,000.')
  return { n: n / a, d: d / a }
}
const multiply = (a: Scalar, b: Scalar) => scalar(a.n * b.n, a.d * b.d)
const plus = (a: Scalar, b: Scalar) => scalar(a.n * b.d + a.d * b.n, a.d * b.d)
function scale(a: Value, b: Scalar): Value {
  if (!(a instanceof Map)) return multiply(a, b)
  return new Map([...a].map(([s, v]) => [s, multiply(v, b)]))
}
function add(a: Value, b: Value): Value {
  if (!(a instanceof Map) && !(b instanceof Map)) return plus(a, b)
  if (!(a instanceof Map) || !(b instanceof Map))
    throw Error('A number must multiply or divide a ticker, as in 2*SPY.')
  for (const [symbol, v] of b) {
    const old = a.get(symbol)
    a.set(symbol, old ? plus(old, v) : v)
  }
  return a
}
function product(a: Value, b: Value, divide: boolean): Value {
  if (divide) {
    if (b instanceof Map)
      throw Error('Divide only by a number. For A/B, build A-B and choose Pair studies → Pair ratio.')
    return scale(a, scalar(b.d, b.n))
  }
  if (!(b instanceof Map)) return scale(a, b)
  if (!(a instanceof Map)) return scale(b, a)
  throw Error('Combine tickers using + or −. Only numbers can multiply a ticker.')
}

export function parseExpression(input: string): Expression {
  if (typeof input !== 'string' || !input.trim()) throw Error('Enter a spread such as QQQ-SPY.')
  if (input.length > maxExpression) throw Error('Use no more than ' + maxExpression + ' characters.')
  // Reject lookalikes and controls before uppercasing. Hyphens inside ticker
  // symbols require square brackets to distinguish them from subtraction.
  if (/[^a-zA-Z0-9 .+*/()[\]\u2212\u2013×÷-]/u.test(input))
    throw Error('Use tickers, numbers, parentheses and + − * /.')
  const text = input
    .toUpperCase()
    .replace(/[\u2212\u2013]/g, '-')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .trim()
  const lex = /[A-Z][A-Z0-9]*(?:\.[A-Z0-9]+)?|\[[A-Z0-9.-]+\]|(?:\d+\.?\d*|\.\d+)|[()+*/-]/y
  const tokens: string[] = []
  for (let p = 0; p < text.length;) {
    if (text[p] === ' ') {
      p++
      continue
    }
    lex.lastIndex = p
    const token = lex.exec(text)?.[0]
    if (!token) throw Error('Check the ticker or number near character ' + (p + 1) + '.')
    tokens.push(token)
    if (tokens.length > 96) throw Error('Simplify the expression to 96 tokens or less.')
    p += token.length
  }
  const components = new Set<string>()
  let cursor = 0
  const peek = () => tokens[cursor]
  function primary(depth: number): Value {
    if (depth > 12) throw Error('Use no more than 12 levels of parentheses.')
    let sign = 1n
    while (peek() === '+' || peek() === '-') {
      if (tokens[cursor++] === '-') sign = -sign
    }
    const token = tokens[cursor++]
    if (!token) throw Error('Finish the expression with a ticker, number or closing parenthesis.')
    if (token === '(') {
      const v = sum(depth + 1)
      if (tokens[cursor++] !== ')') throw Error('Close each opening parenthesis.')
      return sign === 1n ? v : scale(v, { n: -1n, d: 1n })
    }
    if (/^[0-9.]/.test(token)) {
      const [left, right = ''] = token.split('.')
      if (left.length > 7 || right.length > 8)
        throw Error('Use numbers with up to seven digits and eight decimal places.')
      return scalar(sign * BigInt(left + right), 10n ** BigInt(right.length))
    }
    const symbol = token[0] === '[' ? token.slice(1, -1) : token
    if (!isSymbol(symbol))
      throw Error('Check your ticker symbols. Use [BRK-B] for a ticker with a hyphen.')
    components.add(symbol)
    if (components.size > maxLegs) throw Error('Use up to ' + maxLegs + ' different tickers.')
    return new Map([[symbol, { ...one, n: sign }]])
  }
  function term(depth: number) {
    let a = primary(depth)
    while (peek() === '*' || peek() === '/') {
      const op = tokens[cursor++]
      a = product(a, primary(depth), op === '/')
    }
    return a
  }
  function sum(depth: number): Value {
    let a = term(depth)
    while (peek() === '+' || peek() === '-') {
      const op = tokens[cursor++]
      const b = term(depth)
      a = add(a, op === '+' ? b : scale(b, { n: -1n, d: 1n }))
    }
    return a
  }
  const result = sum(0)
  if (cursor !== tokens.length) throw Error('Check the parentheses and put an operator between terms.')
  if (!(result instanceof Map)) throw Error('Include at least one ticker.')
  const legs: Component[] = []
  for (const [symbol, { n, d }] of result) {
    if (!n) continue
    if (abs(n) * 1000000n < d) throw Error('Use a net weight of 0.000001 or more per ticker.')
    legs.push({ symbol, weight: Number(n) / Number(d) })
  }
  if (!legs.length)
    throw Error('These weights cancel out. Keep a nonzero weight on at least one ticker.')
  return { text: text.replace(/ /g, ''), legs }
}
