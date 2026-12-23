import { describe, it, expect } from 'vitest'
import {
  groupIssue,
  aggregate,
  comparePositions,
  groupedPositions,
  readGroups,
  editGroup,
  type DisplayPosition,
} from '../src/broker/positionGroups.ts'
const row: DisplayPosition = {
  symbol: 'NVDA',
  quantity: 10,
  averageCost: 100,
  marketValue: 1200,
  last: 120,
  unrealized: 200,
  openPercent: 20,
  day: 10,
  available: 5,
  reserved: 5,
  realized: 0,
  costBasis: 1000,
  beta: 2,
  shares: 4,
  n: 63,
  reason: '',
}
const second: DisplayPosition = {
  ...row,
  symbol: 'QQQ',
  averageCost: 500,
  marketValue: 4800,
  last: 480,
  unrealized: -200,
  openPercent: -4,
  day: -60,
  costBasis: 5000,
  beta: 1,
  shares: 8,
}
describe('paper position statement', () => {
  it('keeps missing data distinct from zero and weights percentages and betas by the appropriate denominator', () => {
    const all = [row, second]
    expect(aggregate(all, 'day')).toBe(-50)
    expect(aggregate(all, 'beta')).toBeCloseTo(1.2)
    expect(aggregate(all, 'shares')).toBe(12)
    expect(aggregate(all, 'unrealized')).toBe(0)
    expect(aggregate(all, 'openPercent')).toBe(0)
    expect(aggregate(all, 'averageCost')).toBeNull()
    expect(aggregate(all, 'last')).toBeNull()
    expect(aggregate(all, 'quantity')).toBeNull()
    const gap = [
      row,
      { ...second, openPercent: null, beta: null, day: null, unrealized: null, shares: null },
    ]
    for (const key of ['beta', 'day', 'unrealized', 'openPercent', 'shares'] as const)
      expect(aggregate(gap, key)).toBeNull()
    expect(aggregate(gap, 'costBasis')).toBe(6000)
    expect(aggregate([], 'marketValue')).toBeNull()
  })
  it('validates private assignments and preserves a named order across symbol sorting, edits, removals and missing members', () => {
    const group = readGroups({
      names: ['Long term', 'long TERM', 'Week', 'Ungrouped', '\u202eA'],
      assignments: { NVDA: 'Week', QQQ: 'Long term', 'bad.': 'Week', IWM: 'Unknown' },
      mode: 'custom',
      ticks: 1,
    })
    expect(group).toEqual({
      names: ['Long term', 'Week'],
      assignments: { NVDA: 'Week', QQQ: 'Long term' },
      mode: 'custom',
      ticks: false,
    })
    expect(groupedPositions([row, second], group).map(([n]) => n)).toEqual(['Long term', 'Week'])
    expect(groupedPositions([row, second], { ...group, mode: 'category' }).map(([n]) => n)).toEqual([
      'Semiconductors',
      'Funds',
    ])
    expect(groupIssue('week', group.names)).toBeTruthy()
    expect(groupIssue('week', group.names, 'Week')).toBe('')
    expect(editGroup(group, 'Week', 'Long TERM')).toBe(group)
    const replaced = editGroup(group, 'Week', 'Cycle')
    expect(replaced.assignments.NVDA).toBe('Cycle')
    expect(groupedPositions([row, second], editGroup(replaced, 'Cycle', null))).toEqual([
      ['Long term', [second]],
      ['Ungrouped', [row]],
    ])
    expect(groupedPositions([row], group)).toEqual([['Week', [row]]])
  })
  it('keeps unavailable values last in either direction', () => {
    const missing = { ...row, beta: null }
    for (const ascending of [true, false]) {
      const sorted = [missing, second, row].sort((a, b) => comparePositions(a, b, 'beta', ascending))
      expect(sorted).toEqual(ascending ? [second, row, missing] : [row, second, missing])
    }
  })
})
