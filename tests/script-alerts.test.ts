import { describe, expect, it } from 'vitest'
import { makeRule, observeStudy, resetRule, type RuleConfig } from '../src/strategy/alertRules.ts'
import { study } from '../src/strategy/script.ts'
import { messagesFor } from '../src/messages/events.ts'

const bars = [10, 12, 11, 12, 12, 10].map((p, i) => ({
  close: p,
  open: p,
  high: p + 1,
  low: p - 1,
  volume: 100,
  time: Date.UTC(2026, 11, 15, 15, i) / 1000,
}))
const config: RuleConfig = {
  symbol: 'AAPL',
  interval: '1m',
  index: 0,
  threshold: 0,
  direction: 'above',
  repeat: true,
  duration: 0,
  scripted: true,
  code: 'Alert(close > 10, "above ten");',
}
const repeating =
  'plot price=close; Alert(price>10,"Above 10", Alert.BAR, Sound.Bell); Alert(price<11,"Below 11");'
const arm = (patch: Partial<RuleConfig> = {}) => makeRule({ ...config, ...patch }, [], 1, 'local')

describe('Declared alerts', () => {
  it('keeps plots separate from alert calls and has default silent one-time conditions', () => {
    const result = study(config.code, bars, '1m')
    expect(result.plots).toHaveLength(0)
    expect(result.enter).toBeUndefined()
    expect(result.alerts?.[0]).toMatchObject({ text: 'above ten', frequency: 'Once', sound: 'NoSound' })
    expect(Array.from(result.alerts![0].values)).toEqual([0, 1, 1, 1, 1, 0])
    const pair = study(repeating, bars, '1m')
    expect(pair.plots[0].values[1]).toBe(12)
    expect(pair.alerts).toHaveLength(2)
    expect(pair.alerts?.[1].values.at(-1)).toBe(1)
  })
  it('handles historical inputs, conditions, named arguments, continuations and case', () => {
    const result = study(
      'def alert=close[1];\nALERT(condition=close crosses above 11,text="Price > 11",\nAlert.BAR,\nSound.CHIMES);\nAlert(alert>10,"Yesterday",sound=Sound.Ring);',
      bars,
      '1m',
    )
    expect(Array.from(result.alerts![0].values)).toEqual([NaN, 1, 0, 1, 0, 0])
    expect(result.alerts![0]).toMatchObject({ frequency: 'Bar', sound: 'Chimes' })
    expect(result.alerts![1]).toMatchObject({ frequency: 'Once', sound: 'Ring' })
    expect(result.alerts![1].values[0]).toBeNaN()
    expect(study('plot alert = close;', bars).plots[0].values[1]).toBe(12)
  })
  it.each([
    'Alert(yes, "test", Alert.TICK);',
    'Alert(yes, "test", Alert.BAR, Sound.Unknown);',
    'Alert(yes, "test", Alert.BAR,);',
    'Alert(yes,"test",Alert.BAR,"https://example.invalid/file.mp3");',
    'Alert(yes,"test",Alert.BAR, Sound.Ding, Sound.Bell);',
    'Alert(yes,"test",Alert.FREQUENT);',
    'Alert(yes, close);',
    'Alert(yes, "");',
    'Alert(yes, "a\\nb");',
    'Alert(yes, "' + 'x'.repeat(81) + '");',
    'Alert(yes,"a");'.repeat(5),
    'Alert(yes,"a");declare upper;',
    'Alert(GetLastWeek()>25,"future");',
    'Alert(close>HighestAll(close),"future");',
    'Alert(close[-1]>close,"future");',
    'Alert(InertiaAll(close,2)>10,"future");',
    'plot p=Alert(yes,"string");',
  ])('rejects unsafe, ambiguous or unsupported input %s', (s) => {
    expect(() => study(s, bars, '1m')).toThrow()
  })
  it('requires deliberate rule selection, enforces one-time semantics and builds an inbox entry', () => {
    expect(() => arm({ scripted: false })).toThrow(/plot/)
    expect(() => arm({ index: 1 })).toThrow(/Alert/)
    const rule = arm()
    expect(rule.repeat).toBe(false)
    const baseline = observeStudy(rule, bars.slice(0, 1), 1000)
    expect(baseline.event).toBeUndefined()
    const next = observeStudy(baseline.rule, bars.slice(0, 2), 2000)
    expect(next.rule.status).toBe('Triggered')
    expect(next.event).toMatchObject({ side: 'condition', title: 'above ten', time: bars[1].time })
    expect(observeStudy(next.rule, bars.slice(0, 3), 3000).event).toBeUndefined()
    const entry = messagesFor([], [], [], [next.event!])
    expect(entry[0].text).toBe('AAPL · 1m · Alert · above ten')
    expect(entry[0].text).not.toContain('close >')
  })
  it('once per bar admits consecutive matches but ignores same-bar revisions and rewinds', () => {
    const rule = arm({ code: repeating, repeat: false })
    expect(rule.repeat).toBe(true)
    const first = observeStudy(rule, bars.slice(0, 2), 1)
    expect(first.event).toBeUndefined()
    const second = observeStudy(first.rule, bars.slice(0, 3), 2)
    expect(second.event).toMatchObject({ title: 'Above 10', sound: 'Bell' })
    const correction = [...bars.slice(0, 2), { ...bars[2], close: 9 }]
    expect(observeStudy(second.rule, correction, 3).event).toBeUndefined()
    expect(observeStudy(second.rule, bars.slice(0, 2), 4).event).toBeUndefined()
    const third = observeStudy(second.rule, bars.slice(0, 4), 5)
    expect(third.event).toBeDefined()
    expect(third.event?.key).not.toBe(second.event?.key)
    expect(observeStudy(third.rule, bars, 6).event).toBeUndefined()
    expect(observeStudy(resetRule(third.rule, 'Waiting'), bars.slice(0, 5), 7).event).toBeUndefined()
  })
  it('never backfills a missed bar across warm-up, gaps, suspension or expiry', () => {
    const rule = arm({ code: 'Alert(Average(close,2)>0,"ok",Alert.BAR);', duration: 15 })
    const first = observeStudy(rule, bars.slice(0, 1), 1)
    expect(first.rule.status).toBe('Warm-up')
    const second = observeStudy(first.rule, bars.slice(0, 2), 2)
    expect(second.event).toBeUndefined()
    const gap = observeStudy(second.rule, bars.slice(0, 4), 3)
    expect(gap.event).toBeUndefined()
    expect(observeStudy(gap.rule, bars.slice(0, 5), 4).event).toBeDefined()
    expect(observeStudy(gap.rule, bars.slice(0, 5), 900001).rule.status).toBe('Expired')
  })
  it('deduplicates the same call while tracking separate declarations and plot rules independently', () => {
    const first = arm({ code: repeating })
    expect(() =>
      makeRule({ ...config, code: repeating, direction: 'below', threshold: 3 }, [first], 1, 'new'),
    ).toThrow(/exists/)
    expect(makeRule({ ...config, code: repeating, index: 1 }, [first], 1, 'new').title).toBe('Below 11')
    expect(makeRule({ ...config, code: repeating, scripted: false }, [first], 1, 'plot').title).toBe(
      'price',
    )
  })
})
