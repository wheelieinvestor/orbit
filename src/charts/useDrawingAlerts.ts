import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Source } from '../../shared/model.ts'
import { now } from '../lib/format.ts'
import { alertValue, validThreshold } from '../journal/state.ts'
import { recordDrawingTrigger } from '../journal/useJournal.ts'
import type { DrawingBook } from './useDrawings.ts'
import { drawingLabel } from './settings.ts'
import {
  chartTrade,
  drawingPlan,
  pauseWatch,
  sampleLine,
  type ChartSample,
  type Crossing,
  type Watch,
} from './drawingAlerts.ts'

interface Inputs extends Omit<ChartSample, 'now'> {
  source?: Source
  scope: string
  blocked: string
  book: DrawingBook
  failed: boolean
  owner: Document
  host: RefObject<HTMLDivElement | null>
}
export const maxWatches = 8
function ring(context: AudioContext) {
  if (context.state !== 'running') return
  const tone = context.createOscillator(),
    volume = context.createGain(),
    t = context.currentTime
  tone.frequency.value = 740
  volume.gain.setValueAtTime(0, t)
  volume.gain.linearRampToValueAtTime(0.08, t + 0.015)
  volume.gain.exponentialRampToValueAtTime(0.0001, t + 0.3)
  tone.connect(volume).connect(context.destination)
  tone.start(t)
  tone.stop(t + 0.32)
}

export function useDrawingAlerts({
  host,
  source,
  scope,
  blocked,
  book,
  failed,
  owner,
  symbol,
  bars,
  barsAsOf,
  quote,
  session,
  clock,
}: Inputs) {
  const [watches, show] = useState<Watch[]>([])
  const active = useRef<Watch[]>([])
  const [notice, say] = useState('')
  const audio = useRef<AudioContext | null>(null)
  const { marks } = book
  const enabled = !!watches.length
  const [visible, setVisible] = useState(true)
  const live = (source === 'aries' || source === 'public') && !blocked
  const sample = () =>
    live && !failed && !owner.hidden && !document.hidden
      ? chartTrade({ symbol, bars, barsAsOf, quote, session, clock, now: now() })
      : null

  function publish(next: Watch[]) {
    active.current = next
    show(next)
  }
  function cancel(id?: string) {
    publish(id ? active.current.filter((w) => w.id !== id) : [])
    say('')
  }
  function prepareAudio(play: boolean) {
    try {
      const context = audio.current ?? (audio.current = new AudioContext())
      void context
        .resume()
        .then(() => {
          if (play) ring(context)
        })
        .catch(() => say('Sound unavailable. Visual alerts still work.'))
      return true
    } catch {
      say('Sound unavailable. Visual alerts still work.')
      return false
    }
  }
  useEffect(
    () => () => {
      if (audio.current) void audio.current.close().catch(() => {})
      audio.current = null
    },
    [],
  )
  function arm(
    index: number,
    line: number,
    direction: Crossing,
    minutes: number,
    note: string,
    sound: boolean,
  ) {
    const mark = marks[index],
      tick = sample(),
      start = now()
    if (!mark || !tick) return 'Wait for a fresh trade in the latest chart bar.'
    if (
      !['above', 'below', 'either'].includes(direction) ||
      ![15, 60, 240].includes(minutes) ||
      (note && !drawingLabel(note))
    )
      return 'Check the crossing direction, duration and note.'
    const plan = drawingPlan(mark, bars),
      target = plan?.at(tick.bar)[line]
    if (
      !plan ||
      !target ||
      tick.bar < plan.start ||
      tick.bar > plan.end ||
      !validThreshold(target.price)
    )
      return 'This line does not reach the current bar.'
    if (mark.type === 'regression' && plan.start === tick.bar)
      return 'Choose a completed final regression anchor.'
    if (active.current.length >= maxWatches) return 'Stop an alert first. Each chart supports eight.'
    if (active.current.some((w) => w.drawingId === mark.drawingId && w.line === line))
      return 'This line already has an alert.'
    if (sound && !prepareAudio(false)) return 'Turn sound off to continue.'
    const drawingId = book.identify(index)
    if (!drawingId) return 'Choose a visible drawing.'
    const watch: Watch = {
      id: crypto.randomUUID(),
      drawingId,
      scope,
      symbol,
      target: target.label,
      line,
      direction,
      note: drawingLabel(note),
      sound,
      expires: Math.min(start + minutes * 60, tick.expires),
    }
    const initial = sampleLine(watch, plan, tick, start).watch
    if (!initial) return 'This trading session has ended.'
    publish([...active.current, initial])
    say('')
    return ''
  }

  useLayoutEffect(() => {
    const element = host.current
    if (!enabled || !element || typeof IntersectionObserver === 'undefined') return
    // A scrolled-out Quick Chart can retain a cached candle. Keep the
    // visibility observation stable across incoming quote updates.
    const observer = new IntersectionObserver(
      (entries) => {
        const last = entries.at(-1)
        setVisible(!!last && last.isIntersecting && last.intersectionRatio > 0)
      },
      { threshold: [0, 0.001] },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [enabled, host])
  useLayoutEffect(() => {
    if (!enabled) return
    const disconnect = () => {
      publish([])
      say('')
    }
    function evaluate() {
      if (!active.current.length) return
      const at = now()
      const tick =
        live && visible && !failed && !owner.hidden && !document.hidden
          ? chartTrade({ symbol, bars, barsAsOf, quote, session, clock, now: at })
          : null
      const next: Watch[] = [],
        notes: string[] = []
      let play = false
      for (const watch of active.current) {
        if (watch.scope !== scope || !live || watch.symbol !== symbol) {
          notes.push('Chart changed. Alert stopped.')
          continue
        }
        const mark = marks.find((m) => m.drawingId === watch.drawingId)
        const plan = mark && bars.length ? drawingPlan(mark, bars) : null
        if (mark && !mark.hidden && (failed || !bars.length) && at < watch.expires) {
          next.push(pauseWatch(watch, at))
          continue
        }
        if (mark?.type === 'regression' && plan && plan.start === bars.length - 1) {
          notes.push('Regression ends on an open bar. Alert stopped.')
          continue
        }
        const { watch: pending, event, reason } = sampleLine(watch, plan, tick, at)
        if (pending) next.push(pending)
        if (reason) notes.push(reason + ' · ' + watch.target)
        if (event) {
          recordDrawingTrigger(source, event)
          play ||= watch.sound
          notes.push(
            symbol +
              ' crossed ' +
              event.direction +
              ' ' +
              watch.target +
              ' at ' +
              alertValue(event.threshold),
          )
        }
      }
      if (play && audio.current) {
        try {
          ring(audio.current)
        } catch {
          notes.push('Sound unavailable')
        }
      }
      if (notes.length) say(notes.join(' · '))
      if (next.length !== active.current.length || next.some((w, i) => active.current[i] !== w))
        publish(next)
    }
    evaluate()
    const timer = window.setInterval(evaluate, 1000)
    owner.addEventListener('visibilitychange', evaluate)
    if (owner !== document) document.addEventListener('visibilitychange', evaluate)
    window.addEventListener('aries:disconnect', disconnect)
    window.addEventListener('pagehide', disconnect)
    return () => {
      window.clearInterval(timer)
      owner.removeEventListener('visibilitychange', evaluate)
      if (owner !== document) document.removeEventListener('visibilitychange', evaluate)
      window.removeEventListener('aries:disconnect', disconnect)
      window.removeEventListener('pagehide', disconnect)
    }
  }, [
    enabled,
    scope,
    source,
    live,
    failed,
    owner,
    symbol,
    bars,
    barsAsOf,
    quote,
    session,
    clock,
    marks,
    visible,
  ])
  return {
    watches,
    notice,
    live,
    blocked,
    arm,
    cancel,
    sample,
    dismiss: () => say(''),
    previewSound: () => prepareAudio(true),
  }
}

export type DrawingAlerts = ReturnType<typeof useDrawingAlerts>
