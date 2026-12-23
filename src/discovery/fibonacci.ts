import type { Descriptor, PatternConfig, PatternEvent, Point, Pivot } from './patterns.ts'

const fib = (name: string, bullish: boolean, length: number, rule: string): Descriptor => ({
  name: (bullish ? 'Bullish ' : 'Bearish ') + name,
  family: 'Fibonacci',
  direction: bullish ? 'Bullish' : 'Bearish',
  length,
  rule,
})
const retracement = 'The last leg retraces about 61.8% of the preceding leg.'
const extension = 'The first leg measures about 61.8% of the extended final leg.'
const abcd = 'BC measures about 61.8% of AB and AB measures about 61.8% of CD.'
const gartley = abcd + ' CD also spans about 78.6% of XA.'
const butterfly = 'XA measures about 61.8% of AD. BC measures about 78.6% of AB.'
const drives =
  'Two pullbacks each span about 61.8% of the preceding drive. The last drive spans about 127.2% of the second pullback.'
export const fibonacciTypes = {
  retraceUp: fib('3-point retracement', true, 3, retracement),
  retraceDown: fib('3-point retracement', false, 3, retracement),
  extendUp: fib('3-point extension', true, 3, extension),
  extendDown: fib('3-point extension', false, 3, extension),
  abcdUp: fib('ABCD', true, 4, abcd),
  abcdDown: fib('ABCD', false, 4, abcd),
  gartleyUp: fib('Gartley', true, 5, gartley),
  gartleyDown: fib('Gartley', false, 5, gartley),
  butterflyUp: fib('Butterfly', true, 5, butterfly),
  butterflyDown: fib('Butterfly', false, 5, butterfly),
  drivesUp: fib('3 Drive', true, 6, drives),
  drivesDown: fib('3 Drive', false, 6, drives),
}
type Check = [label: string, numerator: number, denominator: number, target: number]
export interface RatioEvidence {
  labels: string
  checks: { label: string; actual: number; target: number }[]
  levels: { ratio: number; price: number }[]
}

// Evaluate once when the final swing becomes observable. A more extreme
// replacement later creates its own observation, never a retroactive signal.
export function fibonacciMatches(swings: Pivot[], end: number, config: PatternConfig): PatternEvent[] {
  const events: PatternEvent[] = []
  const last = swings.at(-1)
  if (!last || last.index + config.strength !== end || swings.length < 3) return events
  const bullish = !last.high
  const sign = bullish ? 1 : -1
  const [d, c, b, a, x, p] = swings
    .slice()
    .reverse()
    .map((point) => point.price * sign)
  const cd = c - d,
    bc = c - b,
    ab = a - b,
    xa = a - x
  const tolerance = (config.ratioTolerance ?? 5) / 100
  function add(id: keyof typeof fibonacciTypes, labels: string, checks: Check[]) {
    const pivots: Point[] = swings.slice(-labels.length)
    const start = pivots[0].index
    if (end - start + 1 < config.minLength || end - start + 1 > config.maxLength) return
    if (checks.some(([, n, r, t]) => !(n > 0 && r > 0 && Math.abs(n / r - t) <= t * tolerance + 1e-12)))
      return
    const levels = [0.382, 0.618, 1].map((ratio) => ({ ratio, price: sign * (d + cd * ratio) }))
    const anchor = pivots.at(-1)!
    events.push({
      id,
      start,
      end,
      pivots,
      guides: [
        [
          { index: anchor.index, price: levels[1].price },
          { index: end, price: levels[1].price },
        ],
      ],
      evidence: {
        labels,
        checks: checks.map(([label, n, r, target]) => ({ label, actual: n / r, target })),
        levels,
      },
    })
  }
  add(bullish ? 'retraceUp' : 'retraceDown', 'BCD', [['CD / BC', cd, bc, 0.618]])
  add(bullish ? 'extendUp' : 'extendDown', 'ABC', [['AB / BC', bc, cd, 0.618]])
  if (swings.length < 4 || !(ab > 0 && bc > 0 && cd > 0)) return events
  const sequence: Check[] = [
    ['BC / AB', bc, ab, 0.618],
    ['AB / CD', ab, cd, 0.618],
  ]
  add(bullish ? 'abcdUp' : 'abcdDown', 'ABCD', sequence)
  if (swings.length < 5 || !(xa > 0)) return events
  if (d > x && b > x && a > c)
    add(bullish ? 'gartleyUp' : 'gartleyDown', 'XABCD', [...sequence, ['CD / XA', cd, xa, 0.786]])
  if (d < x && b > x && a > c)
    add(bullish ? 'butterflyUp' : 'butterflyDown', 'XABCD', [
      ['XA / AD', xa, a - d, 0.618],
      ['BC / AB', bc, ab, 0.786],
    ])
  if (swings.length >= 6 && d < b && b < x)
    add(bullish ? 'drivesUp' : 'drivesDown', 'PXABCD', [
      ['XA / PX', xa, p - x, 0.618],
      ['BC / AB', bc, ab, 0.618],
      ['CD / BC', cd, bc, 1.272],
    ])
  return events
}
