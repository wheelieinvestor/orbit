import { useEffect, useEffectEvent, useState } from 'react'
import type { Source } from '../../shared/model.ts'
import { studyHistory } from './history.ts'
import { useAlertTones } from './alertTones.ts'
import {
  elapsed,
  enabled,
  isDue,
  makeRule,
  observeStudy,
  pairKey,
  resetRule,
  type RuleConfig,
  type StudyNotice,
  type StudyRule,
} from './alertRules.ts'
import { now, sessionLabel, unitPrice } from '../lib/format.ts'

export function useStudyAlerts(source: Source, notify: (msg: string) => void) {
  const audio = useAlertTones()
  const [rules, set] = useState<StudyRule[]>([])
  const [events, log] = useState<StudyNotice[]>([])
  const running = rules.some(enabled)
  const next = useEffectEvent(() => {
    const ms = Date.now()
    if (rules.some((r) => enabled(r) && elapsed(r, ms)))
      set((old) => old.map((r) => (enabled(r) && elapsed(r, ms) ? resetRule(r, 'Expired') : r)))
    const closed = source !== 'demo' && sessionLabel(now()) === 'Market closed'
    const eligible = rules
      .filter((r) => !elapsed(r, ms) && isDue(r, ms, closed))
      .sort((a, b) => a.checked - b.checked)
    const first = eligible[0]
    return first ? eligible.filter((r) => pairKey(r) === pairKey(first)) : null
  })
  const accept = useEffectEvent((queue: StudyRule[], bars: Awaited<ReturnType<typeof studyHistory>>) => {
    const ms = Date.now()
    const changes = new Map<StudyRule, StudyRule>()
    const notices: StudyNotice[] = []
    for (const r of queue) {
      if (!rules.includes(r)) continue
      const { rule, event } = observeStudy(r, bars, ms)
      changes.set(r, rule)
      if (event) notices.push(event)
    }
    set((old) => old.map((r) => changes.get(r) ?? r))
    if (notices.length) {
      log((old) => [...notices, ...old].slice(0, 50))
      const e = notices[0]
      audio.sound(notices.find((n) => n.sound && n.sound !== 'NoSound')?.sound)
      notify(
        (source === 'demo' ? 'Demo · ' : '') +
          e.symbol +
          ' · ' +
          (e.side === 'condition'
            ? 'Alert · ' + e.title
            : e.title + ' crossed ' + e.side + ' ' + unitPrice(e.threshold)),
      )
    }
  })
  useEffect(() => {
    if (!running) return
    let inFlight: AbortController | null = null
    let lastStarted = 0
    async function tick() {
      if (inFlight || document.hidden || Date.now() - lastStarted < 2500) return
      const queue = next()
      if (!queue?.length) return
      const first = queue[0]
      const request = new AbortController()
      inFlight = request
      lastStarted = Date.now()
      try {
        const bars = await studyHistory(source, first.symbol, first.interval, request.signal)
        if (!document.hidden && !request.signal.aborted) accept(queue, bars)
      } catch (e) {
        if (request.signal.aborted) return
        const limited = e instanceof Error && /429|budget|limit|too many|throttl|busy/i.test(e.message)
        set((old) =>
          old.map((r) =>
            (limited ? enabled(r) : queue.includes(r))
              ? resetRule(r, limited ? 'Rate limited' : 'Read error')
              : r,
          ),
        )
        notify(
          limited
            ? 'Study alerts paused at the data limit.'
            : 'Study alert paused. Check the data connection.',
        )
      } finally {
        inFlight = null
      }
    }
    function suspend() {
      inFlight?.abort()
      set((old) => old.map((r) => (enabled(r) ? resetRule(r, 'Waiting') : r)))
    }
    function visibility() {
      if (document.hidden) suspend()
      else void tick()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('aries:disconnect', suspend)
    const timer = setInterval(() => void tick(), 1000)
    void tick()
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('aries:disconnect', suspend)
      inFlight?.abort()
    }
  }, [running, source, notify])
  return {
    audio,
    rules,
    events,
    add(config: RuleConfig) {
      try {
        const rule = makeRule(config, rules, Date.now(), crypto.randomUUID())
        set((old) => [rule, ...old])
        return ''
      } catch (e) {
        return e instanceof Error ? e.message : 'Review the rule.'
      }
    },
    toggle(id: string) {
      const t = Date.now()
      set((old) =>
        old.map((r) =>
          r.id !== id
            ? r
            : enabled(r)
              ? resetRule(r, 'Paused')
              : { ...resetRule(r, 'Waiting'), expires: r.duration ? t + r.duration * 60000 : null },
        ),
      )
    },
    remove(id: string) {
      set((old) => old.filter((r) => r.id !== id))
    },
    clear() {
      log([])
    },
  }
}
export type StudyControl = ReturnType<typeof useStudyAlerts>
