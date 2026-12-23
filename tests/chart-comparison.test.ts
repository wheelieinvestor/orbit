import { it, expect } from 'vitest'
import type { Bar } from '../shared/model.ts'
import { compareSymbol, compareCloses } from '../src/charts/comparison.ts'

const bar = (time: number, price: number): Bar => ({
  time,
  open: price,
  high: price,
  low: price,
  close: price,
  volume: 10,
})
it('anchors returns and normalized price to the first exact shared timestamp', () => {
  const points = compareCloses(
    [bar(1, 60), bar(2, 50), bar(3, 55)],
    [bar(0, 1000), bar(2, 200), bar(3, 240)],
  )
  expect([...points.keys()]).toEqual([2, 3])
  expect(points.get(2)).toMatchObject({ scaled: 50, benchmark: 0, primary: 0 })
  expect(points.get(3)?.scaled).toBeCloseTo(60)
  expect(points.get(3)?.primary).toBeCloseTo(10)
  expect(points.get(3)?.benchmark).toBeCloseTo(20)
})
it('breaks the line on holes on either side and accepts only valid corrections', () => {
  const p = compareCloses(
    [bar(1, 10), bar(2, 10), bar(4, 15), bar(5, 30), bar(6, 32)],
    [bar(1, 0), bar(2, 50), bar(3, 51), bar(4, 52), bar(6, 55), bar(6, 60), bar(6, NaN)],
  )
  expect([...p.keys()]).toEqual([2, 4, 6])
  expect(p.get(2)?.breakAfter).toBe(true)
  expect(p.get(4)?.breakAfter).toBe(true)
  expect(p.get(6)?.scaled).toBe(12)
})
it('ignores future bars on replay and cannot rebase to a future match', () => {
  const main = [bar(1, 10), bar(2, 11)]
  const other = [bar(2, 20), bar(3, 40)]
  expect(compareCloses(main.slice(0, 1), other).size).toBe(0)
  expect(compareCloses(main, other)).toEqual(compareCloses(main, other.slice(0, 1)))
  expect(compareCloses(main, []).size).toBe(0)
  expect(compareCloses([], other).size).toBe(0)
})
it('rejects duplicate or malformed tickers and incompatible session combinations', () => {
  expect(compareSymbol('  spy ', 'QQQ', '5m', 'regular')).toEqual({ symbol: 'SPY' })
  for (const x of [' qqq ', '', '?', 'SPY&source=demo', 'QQQ/SPY', 'SPX'])
    expect(compareSymbol(x, 'QQQ', '5m', 'extended').error).toBeTruthy()
  expect(compareSymbol('SPX', 'QQQ', '5m', 'regular')).toEqual({ symbol: 'SPX' })
})
