import { expect, it } from 'vitest'
import { DEMO_TIME, demoBars } from '../src/fixtures/demo.ts'
import {
  completeDays,
  displayScore,
  grade,
  parseScores,
  phaseValues,
} from '../src/desktop/phaseModel.ts'
import type { Bar } from '../shared/model.ts'
it('scores completed consecutive sessions without using a partly formed day or crossing a data gap', () => {
  const all = demoBars('NVDA', '1d', 'regular')
  const sample = completeDays(all, DEMO_TIME)
  expect(sample).toHaveLength(252)
  expect(sample.at(-1)?.time).toBe(all.at(-2)?.time)
  const gap = all.slice()
  gap.splice(-4, 1)
  expect(completeDays(gap, DEMO_TIME)).toEqual(all.slice(-3, -1))
  expect(completeDays(all.slice(0, -2), DEMO_TIME)).toEqual([])
  expect(completeDays([...all.slice(0, -2), { ...all.at(-2)!, low: 999999 }], DEMO_TIME)).toEqual([])
})
it('uses prior volume, closes including the current completed day and price range, never implicit zeros', () => {
  const bars: Bar[] = Array.from({ length: 252 }, (_, i) => ({
    time: 100 + i,
    open: i + 1,
    high: i + 1,
    low: i + 1,
    close: i + 1,
    volume: i === 251 ? 300 : 100,
  }))
  expect(phaseValues(bars)).toMatchObject({ trend: 4, range: 100, volume: 3, close: 252 })
  expect(phaseValues(bars).month).toBeCloseTo(100 * (252 / 232 - 1))
  expect(phaseValues(bars.slice().reverse()).trend).toBe(0)
  expect(phaseValues(bars.slice(-19))).toEqual({ close: 252 })
  bars[240].volume = null
  expect(phaseValues(bars).volume).toBeUndefined()
  expect(phaseValues(bars.map(() => bars[0])).range).toBeUndefined()
  expect(displayScore('trend', 0)).toBe('0 / 4')
})
it('uses strict comparisons and closed ranges, flagging overlapping user criteria and missing values', () => {
  const rule = {
    point: 'trend' as const,
    up: { mode: 'inside' as const, value: 2, end: 4 },
    down: { mode: 'below' as const, value: 3 },
  }
  expect(grade(rule, 2)).toBe('overlap')
  expect(grade(rule, 3)).toBe('up')
  expect(grade(rule, 4)).toBe('up')
  expect(grade(rule, 1)).toBe('down')
  expect(grade(rule, NaN)).toBe('missing')
  expect(grade(rule, undefined)).toBe('missing')
  expect(grade({ ...rule, up: { mode: 'above', value: 3 } }, 3)).toBe('neutral')
})
it('rejects invalid saved fields, duplicate group names and malformed range rules', () => {
  const data = parseScores({
    selected: 'Test',
    groups: [
      null,
      { name: 'income', rows: [{ point: 'range' }] },
      {
        name: 'Test',
        rows: [
          { point: 'BAD' },
          { point: 'volume', up: { mode: 'inside', value: 7, end: 4 } },
          { point: 'volume' },
        ],
      },
      { name: 'test', rows: [{ point: 'trend' }] },
    ],
  })
  expect(data.selected).toBe('Test')
  expect(data.groups).toHaveLength(4)
  expect(data.groups.at(-1)?.rows).toEqual([{ point: 'volume', mark: false }])
})
