import { expect, it } from 'vitest'
import {
  elapsed,
  enabled,
  isDue,
  makeRule,
  observeStudy,
  resetRule,
  type RuleConfig,
} from '../src/strategy/alertRules.ts'
const data = [10, 11, 12, 10, 8, 12].map((p, i) => ({
  open: p,
  close: p,
  high: p,
  low: p,
  volume: 100,
  time: Date.parse('2026-12-15T14:30Z') / 1000 + i * 60,
}))
const config: RuleConfig = {
  symbol: 'NVDA',
  interval: '1m',
  code: 'plot p=close;',
  direction: 'either',
  index: 0,
  threshold: 11,
  duration: 15,
  repeat: true,
}
const make = (fields: Partial<RuleConfig> = {}) => makeRule({ ...config, ...fields }, [], 0, 'test')
it('baselines quietly and requires an observed threshold crossing between two different closed bars', () => {
  let rule = make()
  const events: string[] = []
  for (let n = 1; n <= data.length; n++) {
    const result = observeStudy(rule, data.slice(0, n), n * 30000)
    rule = result.rule
    if (result.event) events.push(result.event.side)
    expect(observeStudy(rule, data.slice(0, n), n * 30000).event).toBeUndefined()
  }
  expect(events).toEqual(['above', 'below', 'above'])
  expect(enabled(rule)).toBe(true)
  expect(observeStudy(rule, data.slice(0, 2), 200000).rule.last).toEqual({
    time: data[5].time,
    value: 12,
  })
})
it('blocks a repeat after a one-shot or a discontinuous sample, and never bridges unavailable history', () => {
  const r = observeStudy(make({ repeat: false, direction: 'above' }), data.slice(0, 2), 1).rule
  expect(observeStudy(r, data, 2).event).toBeUndefined()
  expect(observeStudy(resetRule(r, 'Waiting'), data.slice(0, 3), 2).event).toBeUndefined()
  const empty = observeStudy(r, [], 2).rule
  expect(empty.status).toBe('No bars')
  expect(observeStudy(empty, data.slice(0, 3), 3).event).toBeUndefined()
  const hit = observeStudy(r, data.slice(0, 3), 2)
  expect(hit.event?.value).toBe(12)
  expect(enabled(hit.rule)).toBe(false)
  expect(observeStudy(hit.rule, data.slice(0, 4), 5).event).toBeUndefined()
  expect(observeStudy(make({ code: 'plot p=Average(close,30);' }), data, 100).rule.status).toBe(
    'Warm-up',
  )
})
it('requires a crossing in both observed values and the revised history', () => {
  const baseline = observeStudy(make(), data.slice(0, 2), 1).rule
  const corrected = [{ ...data[1], open: 12, high: 12, low: 12, close: 12 }, data[2]]
  const up = observeStudy(baseline, corrected, 2)
  expect(up.event).toBeUndefined()
  expect(up.rule.last).toEqual({ time: data[2].time, value: 12 })
  expect(observeStudy(up.rule, [{ ...data[3], time: data[2].time }, data[3]], 3).event).toBeUndefined()
  expect(observeStudy(up.rule, data.slice(0, 4), 3).event?.side).toBe('below')
  const rolling = observeStudy(make({ code: 'plot p = Average(close, 2);' }), data.slice(0, 2), 1).rule
  expect(observeStudy(rolling, data.slice(1, 3), 2).event).toBeUndefined()
})
it('expires before observing new bars, enforces sampling pacing and limits distinct subscriptions', () => {
  const r = observeStudy(make(), data.slice(0, 2), 1000).rule
  expect(isDue(r, 30999, false)).toBe(false)
  expect(isDue(r, 31000, false)).toBe(true)
  expect(isDue(r, 31000, true)).toBe(false)
  expect(elapsed(r, 15 * 60000)).toBe(true)
  expect(observeStudy(r, data.slice(0, 3), 15 * 60000).rule.status).toBe('Expired')
  const group = ['A', 'B', 'C', 'D'].map((symbol) => make({ symbol }))
  expect(() => makeRule(config, group, 0, 'new')).toThrow('four')
  expect(() => makeRule(config, [r], 0, 'new')).toThrow('already')
  expect(() => make({ index: 1 })).toThrow()
  expect(() => make({ threshold: Infinity })).toThrow()
})
